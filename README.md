# flutter-night-watch

Two AI agents that check a Flutter project overnight for outdated packages, security risks and code issues, fix the safe ones, and leave an honest morning report.

## Proof from the real night run

I slept. My agents worked for 6 hours (12:11 AM to 6:11 AM IST, 20 Dec 2026).

- 12 findings: 5 safe fixes applied, 7 risky findings reported and not touched, 0 failed
- SonarQube Quality Gate: passed
- Safe fixes merged only after the quality gate passed

- [Morning report](MORNING-REPORT.md)
- [Demo video (1:53)](https://youtu.be/1FSBTpDX1bI)
- [6-hour run log](runs/run-2026-12-19T18-41-10-127Z/run.log)
- [SonarQube project](https://sonarcloud.io/project/overview?id=k-karthick-raja_flutter-night-watch)

## Setup

Requires **Node.js >= 22.18.0**.

```sh
npm install
cp .env.example .env   # optional; starter deterministic checks need no API keys
```

## Run One Scan

Scan the included `sample_app/`:

```sh
npm run scan
```

Or scan any Flutter project directory:

```sh
node src/cli.js path/to/flutter_app
```

## Night Run

Run overnight with a duration (e.g. 6 hours) and scan interval (e.g. every 30 minutes):

```sh
node src/cli.js sample_app --duration 6 --interval 30
```

For a short test run (e.g. duration 0.05 hours / 3 minutes with 0.5 minute interval):

```sh
node src/cli.js sample_app --duration 0.05 --interval 0.5
```

Useful flags:
- `--dry-run`: classify findings and generate the morning report without modifying files.
- `--resume runs/<run-id>/checkpoint.json`: resume an interrupted run from the last saved finding without redoing finished work.

Run tests:

```sh
npm test
```

## Omega Agents & Validation

Scout and Fixer are genuine Omega agents defined by portable spec files:
- **Scout (`scout.agent.json`)** — Scans the project and finds problems only.
- **Fixer (`fixer.agent.json`)** — Receives findings from Scout one at a time, classifies them as safe or risky, applies safe fixes, and checkpoints progress to disk after every finding.

### Validating Agent Specs with Omega CLI
```sh
npx omega validate --spec scout.agent.json
npx omega validate --spec fixer.agent.json
```

## Architecture (In Simple Words)

1. **Scout (`src/scout.js`, `src/sonarqube.js`)** — Reads `pubspec.yaml`, all `.dart` files using deterministic rules, and open SonarQube Cloud issues for `k-karthick-raja_flutter-night-watch` via the SonarQube Cloud public API (`api/issues/search` and `api/qualitygates/project_status` with organization `k-karthick-raja`). It flags:
   - Outdated pub packages in `pubspec.yaml`
   - `TODO` comments
   - `print()` calls
   - Deprecated Flutter APIs (`RaisedButton`, `FlatButton`, `WillPopScope`, `ThemeData.accentColor`, etc.)
   - Four security patterns: hardcoded secrets/tokens, sensitive data in `print()`/logs, tokens stored in `SharedPreferences`, and plain `http://` endpoints.
   - SonarQube Cloud issues and quality gate status.
2. **Fixer (`src/fixer.js`)** — Classifies every finding as **safe** or **risky**:
   - **Safe fixes** are applied automatically (removing sensitive or debug `print()` calls, upgrading `http://` to `https://`, moving a hardcoded demo secret to `String.fromEnvironment`). SonarQube findings hand off safe fixes to Tirion using `tirion --prompt` in headless permission mode for unattended night runs, tracking attempts so each finding is attempted exactly once.
   - **Risky findings** (token storage migration, package upgrades, deprecated UI/theme APIs, TODOs) are reported only and never auto-modified.
   - **Merge Rule:** Nothing merges to `main` until the SonarQube quality gate passes. Safe fixes happen on a separate branch only.
3. **Checkpointing (`src/checkpoint.js`)** — Saves `runs/<run-id>/checkpoint.json` atomically after every finding so an interrupted run can resume cleanly.
4. **Omega Runtime & Memory (`src/orchestrator.js`)** — Hosts the run inside `@future-agi/omega-sdk`'s local governed harness (`defineHarness`) and records per-finding observations in `@future-agi/omega-memory` (`InMemoryMemoryStore`).
5. **Logs & Morning Report (`src/logger.js`, `src/report.js`)** — Writes a timestamped `runs/<run-id>/run.log` for every step and produces a one-page `runs/<run-id>/morning-report.md` summarizing **Fixed**, **Risky**, **Failed**, and anything **Not Done**.

## AI Tools Used

- **Tirion** — Coding agent used to scaffold, implement, and test the repository.
- **Omega** (`@future-agi/omega-core`, `@future-agi/omega-sdk`, `@future-agi/omega-memory`) — Governed agent harness and memory runtime.
- **SonarQube** — Static code quality and security analysis reference.
- **Gemini** — Underlying model powering the coding workflow.
- **Muse** — Companion ideation and design workflow tool.
