# Flutter Night Watch — Morning Report

- **Run ID:** `run-2026-12-18T19-18-07-896Z`
- **Project:** `K:\Flutter\flutter-night-watch\sample_app`
- **Started:** 2026-12-18T19:18:08.019Z
- **Completed:** 2026-12-18T19:18:08.834Z
- **Resumed from checkpoint:** No

## Summary

| Status | Count |
| --- | ---: |
| Fixed (Safe) | 4 |
| Risky (Reported Only) | 7 |
| Failed | 0 |
| **Total Findings** | **11** |

## Fixed (Safe)

- `lib/main.dart:37` (**print_call**): Replaced print() call with a safe comment.
- `lib/services/auth_service.dart:5` (**security_http_endpoint**): Upgraded http:// to https://.
- `lib/services/auth_service.dart:6` (**security_hardcoded_secret**): Moved hardcoded demo token literal to String.fromEnvironment config lookup.
- `lib/services/auth_service.dart:15` (**security_sensitive_print**): Replaced sensitive print() call with a safe comment.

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
