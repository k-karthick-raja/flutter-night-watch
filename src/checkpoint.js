import fs from 'node:fs/promises';
import path from 'node:path';

export async function loadCheckpoint(checkpointPath) {
  try {
    const raw = await fs.readFile(checkpointPath, 'utf8');
    return JSON.parse(raw);
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return null;
    }
    throw err;
  }
}

export async function saveCheckpoint(checkpointPath, state) {
  await fs.mkdir(path.dirname(checkpointPath), { recursive: true });
  const payload = {
    ...state,
    updatedAt: new Date().toISOString(),
  };
  const tmpPath = `${checkpointPath}.tmp`;
  await fs.writeFile(tmpPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  await fs.rename(tmpPath, checkpointPath);
  return payload;
}

export function createInitialCheckpoint({ runId, projectDir, scoutResult }) {
  return {
    runId,
    projectDir,
    startedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    status: 'running',
    scoutResult,
    processedIds: [],
    results: [],
  };
}
