import fs from 'node:fs/promises';
import path from 'node:path';

export async function createRunLogger(logFilePath, { quiet = false } = {}) {
  await fs.mkdir(path.dirname(logFilePath), { recursive: true });

  async function log(agent, message) {
    const timestamp = new Date().toISOString();
    const entry = `[${timestamp}] [${agent.toUpperCase()}] ${message}`;
    await fs.appendFile(logFilePath, `${entry}\n`, 'utf8');
    if (!quiet) {
      console.log(entry);
    }
    return entry;
  }

  return {
    logFilePath,
    log,
  };
}
