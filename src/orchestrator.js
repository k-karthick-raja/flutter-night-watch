import path from 'node:path';
import { defineHarness } from '@future-agi/omega-sdk';
import { InMemoryMemoryStore, createMemoryRecord } from '@future-agi/omega-memory';
import { runScout } from './scout.js';
import { processFinding } from './fixer.js';
import { createRunLogger } from './logger.js';
import { createInitialCheckpoint, loadCheckpoint, saveCheckpoint } from './checkpoint.js';
import { writeMorningReport } from './report.js';

function makeRunId() {
  return `run-${new Date().toISOString().replace(/[:.]/g, '-')}`;
}

export async function runNightWatch({
  projectDir = 'sample_app',
  runsDir = 'runs',
  runId = null,
  resumeCheckpointPath = null,
  dryRun = false,
  stopAfter = null,
  quiet = false,
  useOmegaHarness = true,
  durationHours = null,
  scanIntervalMinutes = null,
} = {}) {
  const resolvedProjectDir = path.resolve(projectDir);
  const resolvedRunsDir = path.resolve(runsDir);

  let checkpoint = null;
  let resumed = false;
  let initialResumed = false;
  let effectiveRunId = runId || makeRunId();

  if (resumeCheckpointPath) {
    const resolvedResumePath = path.resolve(resumeCheckpointPath);
    checkpoint = await loadCheckpoint(resolvedResumePath);
    if (!checkpoint) {
      throw new Error(`Checkpoint file not found: ${resolvedResumePath}`);
    }
    resumed = true;
    initialResumed = true;
    effectiveRunId = checkpoint.runId;
  }

  const runDir = resumeCheckpointPath
    ? path.dirname(path.resolve(resumeCheckpointPath))
    : path.join(resolvedRunsDir, effectiveRunId);
  const logFilePath = path.join(runDir, 'run.log');
  const checkpointPath = resumeCheckpointPath
    ? path.resolve(resumeCheckpointPath)
    : path.join(runDir, 'checkpoint.json');
  const reportPath = path.join(runDir, 'morning-report.md');

  const logger = await createRunLogger(logFilePath, { quiet });
  const memoryStore = new InMemoryMemoryStore();
  let harness = null;

  if (useOmegaHarness) {
    try {
      const omegaDir = path.join(runDir, '.omega');
      harness = await defineHarness({
        name: 'flutter-night-watch',
        rootDir: omegaDir,
        sandbox: 'local',
      }).start();
      await logger.log('omega', `Started governed Omega harness in ${omegaDir}`);
    } catch (err) {
      await logger.log('omega', `Omega harness fallback (continuing locally): ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  try {
    const startTime = Date.now();
    const durationMs = durationHours !== null && durationHours !== undefined
      ? durationHours * 3600 * 1000
      : null;
    const intervalMs = scanIntervalMinutes !== null && scanIntervalMinutes !== undefined
      ? scanIntervalMinutes * 60 * 1000
      : null;

    let cycleCount = 0;

    while (true) {
      cycleCount += 1;
      await logger.log('cycle', `--- Starting scan cycle ${cycleCount} ---`);

      if (!resumed || cycleCount > 1 || !checkpoint?.scoutResult) {
        await logger.log('scout', `[Scout Agent (scout.agent.json)] Scanning project at ${resolvedProjectDir} (cycle ${cycleCount})`);
        const scoutResult = await runScout(resolvedProjectDir);
        
        const qgStatus = scoutResult.stats?.sonarQualityGateStatus;
        if (qgStatus && qgStatus !== 'OK' && qgStatus !== 'PASSED') {
          await logger.log('scout', `[SonarQube Quality Gate] Status is ${qgStatus}. Nothing merges to main until quality gate passes.`);
        }

        await logger.log(
          'scout',
          `Scan complete: ${scoutResult.stats.totalFindings} findings across ${scoutResult.stats.dartFilesScanned} Dart files. (SonarQube QG: ${qgStatus ?? 'N/A'})`,
        );

        if (!checkpoint) {
          checkpoint = createInitialCheckpoint({
            runId: effectiveRunId,
            projectDir: resolvedProjectDir,
            scoutResult,
          });
        } else {
          checkpoint.scoutResult = scoutResult;
        }
        await saveCheckpoint(checkpointPath, checkpoint);
        await logger.log('checkpoint', `Saved checkpoint (${checkpoint.processedIds.length}/${checkpoint.scoutResult.findings.length} findings processed).`);
      } else {
        await logger.log(
          'checkpoint',
          `Resumed run ${checkpoint.runId} from checkpoint (${checkpoint.processedIds.length}/${checkpoint.scoutResult.findings.length} already processed).`,
        );
        resumed = false;
      }

      const processedSet = new Set(checkpoint.processedIds);
      const findings = checkpoint.scoutResult.findings;
      let processedThisInvocation = 0;
      let newFindingsProcessedInCycle = 0;

      for (const finding of findings) {
        if (processedSet.has(finding.id)) {
          continue;
        }

        if (stopAfter !== null && processedThisInvocation >= stopAfter) {
          await logger.log('checkpoint', `Stopping early after ${processedThisInvocation} findings (stopAfter=${stopAfter}).`);
          return {
            runId: checkpoint.runId,
            runDir,
            checkpointPath,
            logFilePath,
            reportPath: null,
            status: 'paused',
            resumed: false,
            checkpoint,
            report: null,
          };
        }

        await logger.log('fixer', `[Fixer Agent (fixer.agent.json)] Evaluating ${finding.id} (${finding.category}) at ${finding.file}:${finding.line}`);
        const outcome = await processFinding(finding, checkpoint.projectDir, { dryRun });
        await logger.log('fixer', `${finding.id} -> ${outcome.status.toUpperCase()} (${outcome.classification}): ${outcome.detail}`);

        checkpoint.processedIds.push(finding.id);
        checkpoint.results.push(outcome);
        processedSet.add(finding.id);
        processedThisInvocation += 1;
        newFindingsProcessedInCycle += 1;

        await saveCheckpoint(checkpointPath, checkpoint);
        await logger.log('checkpoint', `Saved progress (${checkpoint.processedIds.length}/${findings.length}).`);

        await memoryStore.put(
          createMemoryRecord({
            scope: 'session',
            sessionId: checkpoint.runId,
            kind: 'observation',
            importance: outcome.classification === 'risky' ? 0.8 : 0.5,
            content: `${finding.id} [${outcome.status}] ${finding.file}:${finding.line} - ${outcome.detail}`,
            tags: [finding.category, outcome.classification, outcome.status],
          }),
        );
      }

      await logger.log('cycle', `Cycle ${cycleCount} finished. Processed ${newFindingsProcessedInCycle} new findings.`);

      // Check if we should exit or wait for next interval
      const now = Date.now();
      const elapsed = now - startTime;

      if (durationMs !== null && elapsed >= durationMs) {
        await logger.log('run', `Run duration of ${durationHours} hours reached. Ending run.`);
        break;
      }

      if (intervalMs === null || durationMs === null && intervalMs === null) {
        // Single shot run without interval
        break;
      }

      // Calculate time to wait
      const remainingDuration = durationMs !== null ? durationMs - (Date.now() - startTime) : null;
      const sleepTime = remainingDuration !== null ? Math.min(intervalMs, remainingDuration) : intervalMs;

      if (sleepTime <= 0) {
        break;
      }

      await logger.log('cycle', `Waiting ${(sleepTime / 1000).toFixed(1)}s until next scan cycle...`);
      await new Promise((resolve) => setTimeout(resolve, sleepTime));

      if (durationMs !== null && Date.now() - startTime >= durationMs) {
        await logger.log('run', `Run duration reached after sleep. Ending run.`);
        break;
      }
    }

    const completedAt = new Date().toISOString();
    checkpoint.status = 'completed';
    checkpoint.completedAt = completedAt;
    await saveCheckpoint(checkpointPath, checkpoint);

    const report = await writeMorningReport(reportPath, {
      runId: checkpoint.runId,
      projectDir: checkpoint.projectDir,
      startedAt: checkpoint.startedAt,
      completedAt,
      results: checkpoint.results,
      resumed: initialResumed,
      sonarQualityGateStatus: checkpoint.scoutResult?.stats?.sonarQualityGateStatus,
    });
    await logger.log('report', `Morning report written to ${reportPath}`);

    return {
      runId: checkpoint.runId,
      runDir,
      checkpointPath,
      logFilePath,
      reportPath,
      status: 'completed',
      resumed: initialResumed,
      checkpoint,
      report,
    };
  } finally {
    if (harness) {
      await harness.stop();
      await logger.log('omega', 'Stopped Omega harness.');
    }
  }
}
