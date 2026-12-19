import fs from 'node:fs/promises';
import path from 'node:path';

export function generateMorningReport({ runId, projectDir, startedAt, completedAt, results, resumed = false, sonarQualityGateStatus = 'OK' }) {
  const fixed = results.filter((r) => r.status === 'fixed');
  const risky = results.filter((r) => r.status === 'risky');
  const failed = results.filter((r) => r.status === 'failed');
  const skipped = results.filter((r) => r.status === 'skipped');

  const lines = [
    '# Flutter Night Watch — Morning Report',
    '',
    `- **Run ID:** \`${runId}\``,
    `- **Project:** \`${projectDir}\``,
    `- **Started:** ${startedAt}`,
    `- **Completed:** ${completedAt}`,
    `- **Resumed from checkpoint:** ${resumed ? 'Yes' : 'No'}`,
    '',
    '## Summary',
    '',
    `| Status | Count |`,
    `| --- | ---: |`,
    `| Fixed (Safe) | ${fixed.length} |`,
    `| Risky (Reported Only) | ${risky.length} |`,
    `| Failed | ${failed.length} |`,
    ...(skipped.length > 0 ? [`| Skipped (Dry Run) | ${skipped.length} |`] : []),
    `| **Total Findings** | **${results.length}** |`,
    '',
    '## SonarQube & Merge Gate Status',
    '',
    `- **SonarQube Quality Gate Status:** ${sonarQualityGateStatus}`,
    `- **Merge Status:** ${sonarQualityGateStatus === 'ERROR' || sonarQualityGateStatus === 'FAIL' ? 'BLOCKED (Quality gate has not passed)' : 'READY (Nothing merges to main until quality gate passes)'}`,
    '',
    '## Fixed (Safe)',
    '',
    ...(fixed.length > 0
      ? fixed.map((r) => `- \`${r.file}:${r.line}\` (**${r.category}**): ${r.detail}`)
      : ['- None.']),
    '',
    '## Risky (Reported Only — Manual Review Required)',
    '',
    ...(risky.length > 0
      ? risky.map((r) => `- \`${r.file}:${r.line}\` (**${r.category}**): ${r.detail}`)
      : ['- None.']),
    '',
    '## Failed',
    '',
    ...(failed.length > 0
      ? failed.map((r) => `- \`${r.file}:${r.line}\` (**${r.category}**): ${r.detail}`)
      : ['- None.']),
    '',
    '## Honest Notes / Not Done',
    '',
    '- Deterministic static checks only (no LLM calls were used for scanning or fixing).',
    '- Risky items (storage migrations, package upgrades, deprecated UI APIs, TODOs) were not auto-modified.',
    '- `dart analyze` and `flutter test` were not executed automatically by this starter runner; run them manually after reviewing changes.',
    '',
  ];

  return lines.join('\n');
}

export async function writeMorningReport(reportPath, reportParams) {
  await fs.mkdir(path.dirname(reportPath), { recursive: true });
  const markdown = generateMorningReport(reportParams);
  await fs.writeFile(reportPath, markdown, 'utf8');
  return markdown;
}
