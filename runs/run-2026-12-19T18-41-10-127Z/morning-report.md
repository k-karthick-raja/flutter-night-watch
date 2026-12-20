# Flutter Night Watch — Morning Report

- **Run ID:** `run-2026-12-19T18-41-10-127Z`
- **Project:** `K:\Flutter\flutter-night-watch\sample_app`
- **Started:** 2026-12-19T18:41:11.317Z
- **Completed:** 2026-12-20T00:41:10.170Z
- **Resumed from checkpoint:** No

## Summary

| Status | Count |
| --- | ---: |
| Fixed (Safe) | 5 |
| Risky (Reported Only) | 7 |
| Failed | 0 |
| **Total Findings** | **12** |

## SonarQube & Merge Gate Status

- **SonarQube Quality Gate Status:** OK
- **Merge Status:** READY (Nothing merges to main until quality gate passes)

## Fixed (Safe)

- `lib/main.dart:37` (**print_call**): Replaced print() call with a safe comment.
- `src/cli.js:21` (**sonarqube_issue**): Harmed off to Tirion headless successfully: Prefer `Number.parseFloat` over `parseFloat`.
- `src/cli.js:24` (**sonarqube_issue**): Harmed off to Tirion headless successfully: Prefer `Number.parseFloat` over `parseFloat`.
- `sample_app/pubspec.yaml:1` (**sonarqube_issue**): Harmed off to Tirion headless successfully: Dependency versions are not predictable if the lock file (pubspec.lock) is missing.
- `src/scout.js:283` (**sonarqube_issue**): Harmed off to Tirion headless successfully: Provide a compare function to avoid sorting elements alphabetically.

## Risky (Reported Only — Manual Review Required)

- `pubspec.yaml:12` (**outdated_package**): Major package upgrade may introduce breaking API changes.
- `pubspec.yaml:13` (**outdated_package**): Package upgrade requires pub get and compatibility verification.
- `pubspec.yaml:14` (**outdated_package**): Major package upgrade may introduce breaking API changes.
- `lib/main.dart:13` (**todo**): TODO comments require developer context and should not be auto-resolved.
- `lib/main.dart:18` (**deprecated_api**): Replacing deprecated Flutter widgets/theme APIs may affect UI layout or behavior.
- `lib/main.dart:35` (**deprecated_api**): Replacing deprecated Flutter widgets/theme APIs may affect UI layout or behavior.
- `lib/services/auth_service.dart:19` (**security_shared_prefs_token**): Migrating token storage from SharedPreferences to flutter_secure_storage touches auth and persistence.

## Failed

- None.

## Honest Notes / Not Done

- Deterministic static checks only (no LLM calls were used for scanning or fixing).
- Risky items (storage migrations, package upgrades, deprecated UI APIs, TODOs) were not auto-modified.
- `dart analyze` and `flutter test` were not executed automatically by this starter runner; run them manually after reviewing changes.
