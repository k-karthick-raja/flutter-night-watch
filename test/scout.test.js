import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runScout, scanDartFile, scanPubspec } from '../src/scout.js';

async function createSeededFlutterProject(tmpDir) {
  await fs.mkdir(path.join(tmpDir, 'lib', 'services'), { recursive: true });
  await fs.writeFile(
    path.join(tmpDir, 'pubspec.yaml'),
    [
      'name: seeded_app',
      'dependencies:',
      '  flutter:',
      '    sdk: flutter',
      '  http: ^0.13.5',
      '  shared_preferences: ^2.0.15',
      '  provider: ^5.0.0',
    ].join('\n'),
    'utf8',
  );
  await fs.writeFile(
    path.join(tmpDir, 'lib', 'main.dart'),
    [
      '// TODO: Add dark theme',
      'Widget buildBtn() => RaisedButton(onPressed: () { print("tap"); });',
    ].join('\n'),
    'utf8',
  );
  await fs.writeFile(
    path.join(tmpDir, 'lib', 'services', 'auth_service.dart'),
    [
      "const String baseUrl = 'http://api.example.com/v1';",
      "const String apiToken = 'DEMO_TOKEN_PLACEHOLDER';",
      'Future<void> save() async {',
      "  print('Token: $apiToken');",
      "  await prefs.setString('auth_token', apiToken);",
      '}',
    ].join('\n'),
    'utf8',
  );
}

test('runScout detects all seeded problems in a Flutter project', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'scout-full-'));
  try {
    await createSeededFlutterProject(tmpDir);
    const result = await runScout(tmpDir);

    assert.equal(result.agent, 'scout');
    assert.ok(result.findings.length >= 10, `Expected at least 10 findings, got ${result.findings.length}`);

    const categories = new Set(result.findings.map((f) => f.category));
    assert.ok(categories.has('outdated_package'), 'Should detect outdated pub packages');
    assert.ok(categories.has('todo'), 'Should detect TODO comments');
    assert.ok(categories.has('print_call'), 'Should detect general print() calls');
    assert.ok(categories.has('deprecated_api'), 'Should detect deprecated Flutter API usage');
    assert.ok(categories.has('security_hardcoded_secret'), 'Should detect hardcoded secret/token placeholder');
    assert.ok(categories.has('security_sensitive_print'), 'Should detect sensitive data in print()');
    assert.ok(categories.has('security_shared_prefs_token'), 'Should detect token saved in SharedPreferences');
    assert.ok(categories.has('security_http_endpoint'), 'Should detect plain http:// endpoint');

    const secretFinding = result.findings.find((f) => f.category === 'security_hardcoded_secret');
    assert.equal(secretFinding.meta.literalValue, 'DEMO_TOKEN_PLACEHOLDER');
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('runScout runs cleanly against sample_app', async () => {
  const result = await runScout(path.resolve('sample_app'));
  assert.equal(result.agent, 'scout');
  assert.ok(result.stats.dartFilesScanned >= 2);
  assert.ok(Array.isArray(result.findings));
});

test('scanPubspec flags outdated packages and marks major vs minor upgrades', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'scout-pubspec-'));
  try {
    const pubspecPath = path.join(tmpDir, 'pubspec.yaml');
    await fs.writeFile(
      pubspecPath,
      [
        'name: test_app',
        'dependencies:',
        '  http: ^0.13.5',
        '  shared_preferences: ^2.0.15',
        '  intl: ^0.19.0',
      ].join('\n'),
      'utf8',
    );

    const findings = await scanPubspec(pubspecPath, tmpDir);
    assert.equal(findings.length, 2);

    const httpFinding = findings.find((f) => f.meta.packageName === 'http');
    assert.equal(httpFinding.meta.isMajorUpgrade, true);

    const prefsFinding = findings.find((f) => f.meta.packageName === 'shared_preferences');
    assert.equal(prefsFinding.meta.isMajorUpgrade, false);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('scanDartFile ignores localhost http:// and clean code', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'scout-dart-'));
  try {
    const dartPath = path.join(tmpDir, 'clean.dart');
    await fs.writeFile(
      dartPath,
      [
        "const String localApi = 'http://localhost:8080/health';",
        "const String secureApi = 'https://api.example.com/v1';",
        'void greet() {',
        "  final label = 'ok';",
        '}',
      ].join('\n'),
      'utf8',
    );

    const findings = await scanDartFile(dartPath, tmpDir);
    assert.equal(findings.length, 0);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
