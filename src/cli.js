#!/usr/bin/env node
import { runNightWatch } from './orchestrator.js';

function parseArgs(argv) {
  const args = argv.slice(2);
  let projectDir = 'sample_app';
  let resumeCheckpointPath = null;
  let dryRun = false;
  let durationHours = null;
  let scanIntervalMinutes = null;
  let runId = null;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--resume' && args[i + 1]) {
      resumeCheckpointPath = args[i + 1];
      i += 1;
    } else if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--duration' && args[i + 1]) {
      durationHours = Number.parseFloat(args[i + 1]);
      i += 1;
    } else if (arg === '--interval' && args[i + 1]) {
      scanIntervalMinutes = Number.parseFloat(args[i + 1]);
      i += 1;
    } else if (arg === '--run-id' && args[i + 1]) {
      runId = args[i + 1];
      i += 1;
    } else if (!arg.startsWith('-')) {
      projectDir = arg;
    }
  }

  return { projectDir, resumeCheckpointPath, dryRun, durationHours, scanIntervalMinutes, runId };
}

const options = parseArgs(process.argv);
const result = await runNightWatch(options);

if (result.report) {
  console.log('\n' + result.report);
}
