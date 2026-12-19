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
  runId = makeRunId(),
  resumeCheckpointPath = null,
  dryRun = false,
  stopAfter = null,
  quiet = false,
  useOmegaHarness = true,
} = {}) {
  const resolvedProjectDir = path.resolve(projectDir);
  const resolvedRunsDir = path.resolve(runsDir);

  let checkpoint = null;
  let resumed = false;
  let effectiveRunId = runId;

  if (resumeCheckpointPath) {
    const resolvedResumePath = path.resolve(resumeCheckpointPath);
    checkpoint = await loadCheckpoint(resolvedResumePath);
    if (!checkpoint) {
      throw new Error(`Checkpoint file not found: ${resolvedResumePath}`);
    }
    resumed = true;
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
    if (!resumed) {
      await logger.log('scout', `[Scout Agent (scout.agent.json)] Scanning project at ${resolvedProjectDir}`);
      const scoutResult = await runScout(resolvedProjectDir);
      
      // Check SonarQube quality gate: nothing merges/passes to main until quality gate passes
      const qgStatus = scoutResult.stats?.sonarQualityGateStatus;
      if (qgStatus && qgStatus !== 'OK' && qgStatus !== 'PASSED') {
        await logger.log('scout', `[SonarQube Quality Gate] Status is ${qgStatus}. Nothing merges to main until quality gate passes.`);
      }

      await logger.log(
        'scout',
        `Scan complete: ${scoutResult.stats.totalFindings} findings across ${scoutResult.stats.dartFilesScanned} Dart files. (SonarQube QG: ${qgStatus ?? 'N/A'})`,
      );

      checkpoint = createInitialCheckpoint({
        runId: effectiveRunId,
        projectDir: resolvedProjectDir,
        scoutResult,
      });
      await saveCheckpoint(checkpointPath, checkpoint);
      await logger.log('checkpoint', `Saved initial checkpoint (${checkpoint.scoutResult.findings.length} findings queued).`);
    } else {
      await logger.log(
        'checkpoint',
        `Resuming run ${checkpoint.runId} from checkpoint (${checkpoint.processedIds.length}/${checkpoint.scoutResult.findings.length} already processed).`,
      );
    }

    const processedSet = new Set(checkpoint.processedIds);
    const findings = checkpoint.scoutResult.findings;
    let processedThisInvocation = 0;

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
          resumed,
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
      resumed,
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
      resumed,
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
