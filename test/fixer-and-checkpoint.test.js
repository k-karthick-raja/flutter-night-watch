import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { classifyFinding } from '../src/fixer.js';
import { runNightWatch } from '../src/orchestrator.js';
import { loadCheckpoint } from '../src/checkpoint.js';

async function copyDir(src, dest) {
  await fs.mkdir(dest, { recursive: true });
  const entries = await fs.readdir(src, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      await copyDir(srcPath, destPath);
    } else {
      await fs.copyFile(srcPath, destPath);
    }
  }
}

test('classifyFinding separates safe fixes from risky findings', () => {
  assert.equal(classifyFinding({ category: 'security_sensitive_print' }).classification, 'safe');
  assert.equal(classifyFinding({ category: 'print_call' }).classification, 'safe');
  assert.equal(classifyFinding({ category: 'security_http_endpoint' }).classification, 'safe');
  assert.equal(classifyFinding({ category: 'security_hardcoded_secret' }).classification, 'safe');

  assert.equal(classifyFinding({ category: 'security_shared_prefs_token' }).classification, 'risky');
  assert.equal(classifyFinding({ category: 'outdated_package', meta: { isMajorUpgrade: true } }).classification, 'risky');
  assert.equal(classifyFinding({ category: 'deprecated_api' }).classification, 'risky');
  assert.equal(classifyFinding({ category: 'todo' }).classification, 'risky');
});

test('runNightWatch saves checkpoints after every finding and resumes without redoing finished work', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'night-watch-resume-'));
  const projectCopy = path.join(tmpDir, 'app');
  const runsDir = path.join(tmpDir, 'runs');

  try {
    await fs.mkdir(path.join(projectCopy, 'lib', 'services'), { recursive: true });
    await fs.writeFile(
      path.join(projectCopy, 'pubspec.yaml'),
      'name: resume_app\ndependencies:\n  http: ^0.13.5\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(projectCopy, 'lib', 'services', 'auth_service.dart'),
      [
        "const String baseUrl = 'http://api.example.com/v1';",
        "const String apiToken = 'DEMO_TOKEN_PLACEHOLDER';",
        'void logIt() {',
        "  print('Token: $apiToken');",
        "  prefs.setString('auth_token', apiToken);",
        '}',
      ].join('\n'),
      'utf8',
    );

    // 1. First run pauses after 2 findings
    const firstRun = await runNightWatch({
      projectDir: projectCopy,
      runsDir,
      runId: 'test-resume-run',
      stopAfter: 2,
      quiet: true,
      useOmegaHarness: false,
    });

    assert.equal(firstRun.status, 'paused');
    const savedMidway = await loadCheckpoint(firstRun.checkpointPath);
    assert.equal(savedMidway.status, 'running');
    assert.equal(savedMidway.processedIds.length, 2);

    const logAfterFirst = await fs.readFile(firstRun.logFilePath, 'utf8');
    assert.match(logAfterFirst, /\[SCOUT\]/);
    assert.match(logAfterFirst, /\[CHECKPOINT\]/);

    // 2. Resume from checkpoint; should NOT re-run Scout or re-process first 2 findings
    const resumedRun = await runNightWatch({
      resumeCheckpointPath: firstRun.checkpointPath,
      quiet: true,
      useOmegaHarness: false,
    });

    assert.equal(resumedRun.status, 'completed');
    assert.equal(resumedRun.resumed, true);
    assert.equal(resumedRun.checkpoint.processedIds.length, savedMidway.scoutResult.findings.length);
    assert.equal(resumedRun.checkpoint.results.length, savedMidway.scoutResult.findings.length);

    // Verify safe fixes were applied to the copied Dart file
    const updatedDart = await fs.readFile(
      path.join(projectCopy, 'lib', 'services', 'auth_service.dart'),
      'utf8',
    );
    assert.ok(updatedDart.includes('https://api.example.com/v1'), 'http:// should be upgraded to https://');
    assert.ok(!updatedDart.includes('DEMO_TOKEN_PLACEHOLDER'), 'DEMO_TOKEN_PLACEHOLDER should be moved to env config');
    assert.ok(updatedDart.includes("String.fromEnvironment('API_TOKEN'"), 'Should use String.fromEnvironment');
    assert.ok(updatedDart.includes('Removed sensitive print statement'), 'Sensitive print should be removed');
    assert.ok(updatedDart.includes("prefs.setString('auth_token', apiToken)"), 'Risky SharedPreferences call should NOT be auto-modified');

    // Verify morning report was generated
    assert.ok(resumedRun.report.includes('Flutter Night Watch — Morning Report'));
    assert.ok(resumedRun.report.includes('Fixed (Safe)'));
    assert.ok(resumedRun.report.includes('Risky (Reported Only'));
    assert.ok(resumedRun.report.includes('Resumed from checkpoint:** Yes'));
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('runNightWatch supports duration and interval options for night runs', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'night-watch-night-'));
  const projectCopy = path.join(tmpDir, 'app');
  const runsDir = path.join(tmpDir, 'runs');

  try {
    await fs.mkdir(path.join(projectCopy, 'lib'), { recursive: true });
    await fs.writeFile(
      path.join(projectCopy, 'pubspec.yaml'),
      'name: night_app\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(projectCopy, 'lib', 'main.dart'),
      "void main() { print('hello night runner'); }\n",
      'utf8',
    );

    const result = await runNightWatch({
      projectDir: projectCopy,
      runsDir,
      runId: 'test-night-run',
      durationHours: 0.0001, // extremely short duration (~360ms)
      scanIntervalMinutes: 0.001,
      quiet: true,
      useOmegaHarness: false,
    });

    assert.equal(result.status, 'completed');
    assert.ok(result.logFilePath);
    assert.ok(result.reportPath);

    const logContent = await fs.readFile(result.logFilePath, 'utf8');
    assert.match(logContent, /\[CYCLE\]/);
    assert.match(logContent, /\[SCOUT\]/);
    assert.match(logContent, /\[FIXER\]/);

    const reportContent = await fs.readFile(result.reportPath, 'utf8');
    assert.match(reportContent, /Flutter Night Watch — Morning Report/);
    assert.match(reportContent, /Fixed \(Safe\)/);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('runNightWatch integrates with Omega harness and produces runs/ artifacts', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'night-watch-omega-'));
  const projectCopy = path.join(tmpDir, 'app');
  const runsDir = path.join(tmpDir, 'runs');

  try {
    await copyDir(path.resolve('sample_app'), projectCopy);
    const result = await runNightWatch({
      projectDir: projectCopy,
      runsDir,
      runId: 'test-omega-run',
      quiet: true,
      useOmegaHarness: true,
    });

    assert.equal(result.status, 'completed');
    const logContent = await fs.readFile(result.logFilePath, 'utf8');
    assert.match(logContent, /\[OMEGA\]/);
    assert.match(logContent, /\[REPORT\]/);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
