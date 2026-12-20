import fs from 'node:fs/promises';
import path from 'node:path';
import { fetchSonarQubeData } from './sonarqube.js';

export const OUTDATED_PACKAGE_BASELINES = {
  http: '1.2.0',
  shared_preferences: '2.3.0',
  provider: '6.1.0',
  dio: '5.4.0',
  flutter_bloc: '8.1.0',
  intl: '0.19.0',
  url_launcher: '6.3.0',
};

export const DEPRECATED_APIS = [
  {
    pattern: /\bRaisedButton\b/,
    api: 'RaisedButton',
    replacement: 'ElevatedButton',
    message: 'RaisedButton is deprecated in Flutter; use ElevatedButton instead.',
  },
  {
    pattern: /\bFlatButton\b/,
    api: 'FlatButton',
    replacement: 'TextButton',
    message: 'FlatButton is deprecated in Flutter; use TextButton instead.',
  },
  {
    pattern: /\bOutlineButton\b/,
    api: 'OutlineButton',
    replacement: 'OutlinedButton',
    message: 'OutlineButton is deprecated in Flutter; use OutlinedButton instead.',
  },
  {
    pattern: /\bWillPopScope\b/,
    api: 'WillPopScope',
    replacement: 'PopScope',
    message: 'WillPopScope is deprecated in Flutter; use PopScope instead.',
  },
  {
    pattern: /\baccentColor\b/,
    api: 'ThemeData.accentColor',
    replacement: 'colorScheme.secondary',
    message: 'ThemeData.accentColor is deprecated; use colorScheme.secondary instead.',
  },
  {
    pattern: /Scaffold\.of\([^)]*\)\.showSnackBar\b/,
    api: 'Scaffold.of(context).showSnackBar',
    replacement: 'ScaffoldMessenger.of(context).showSnackBar',
    message: 'Scaffold.of(context).showSnackBar is deprecated; use ScaffoldMessenger.of(context).showSnackBar.',
  },
];

const IGNORED_DIRS = new Set(['.git', '.dart_tool', 'build', 'node_modules', '.idea']);

const SENSITIVE_PRINT_RE = /\b(?:print|debugPrint|log)\s*\([^)]*(?:token|password|secret|api_?key|credential|auth|jwt|bearer)[^)]*\)/i;
const GENERAL_PRINT_RE = /\bprint\s*\(/;
const TODO_RE = /(?:\/\/|\/\*)\s*TODO\b[:\s-]*(.*)/i;
const HARDCODED_SECRET_RE = /(?:const|final|var|String)\s+\w*(?:token|secret|key|password|credential)\w*\s*=\s*(['"])([^'"]+)\1/i;
const SHARED_PREFS_TOKEN_RE = /\.setString\(\s*(['"])([^'"]*(?:token|auth|jwt|session|secret|refresh|credential)[^'"]*)\1/i;
const INSECURE_HTTP_RE = /(['"`])(http:\/\/(?!localhost\b|127\.0\.0\.1\b)[^'"`\s]+)\1/i;

function parseSemver(versionStr) {
  const cleaned = versionStr.trim().replace(/^[\^~>=<\s]+/, '');
  const match = cleaned.match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    raw: cleaned,
  };
}

function compareSemver(a, b) {
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  return a.patch - b.patch;
}

export async function scanPubspec(pubspecPath, rootDir = path.dirname(pubspecPath)) {
  const content = await fs.readFile(pubspecPath, 'utf8');
  const lines = content.split(/\r?\n/);
  const relPath = path.relative(rootDir, pubspecPath).replace(/\\/g, '/');
  const findings = [];

  let currentSection = null;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }

    if (/^[a-zA-Z0-9_]+:\s*$/.test(line)) {
      currentSection = trimmed.slice(0, -1);
      continue;
    }

    if (currentSection !== 'dependencies' && currentSection !== 'dev_dependencies') {
      continue;
    }

    const depMatch = line.match(/^\s{2}([a-zA-Z0-9_]+)\s*:\s*([^\s#]+)/);
    if (!depMatch) {
      continue;
    }

    const [, packageName, versionSpec] = depMatch;
    const baseline = OUTDATED_PACKAGE_BASELINES[packageName];
    if (!baseline) {
      continue;
    }

    const current = parseSemver(versionSpec);
    const target = parseSemver(baseline);
    if (!current || !target) {
      continue;
    }

    if (compareSemver(current, target) < 0) {
      const isMajorUpgrade = target.major > current.major;
      findings.push({
        category: 'outdated_package',
        rule: 'outdated-pub-package',
        severity: isMajorUpgrade ? 'high' : 'medium',
        file: relPath,
        line: i + 1,
        snippet: trimmed,
        message: `Package "${packageName}" (${versionSpec}) is outdated; recommended >= ^${baseline}.`,
        meta: {
          packageName,
          currentVersion: versionSpec,
          recommendedVersion: `^${baseline}`,
          isMajorUpgrade,
        },
      });
    }
  }

  return findings;
}

export async function scanDartFile(filePath, rootDir = path.dirname(filePath)) {
  const content = await fs.readFile(filePath, 'utf8');
  const lines = content.split(/\r?\n/);
  const relPath = path.relative(rootDir, filePath).replace(/\\/g, '/');
  const findings = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const lineNumber = i + 1;
    const snippet = line.trim();

    if (!snippet) {
      continue;
    }

    const todoMatch = line.match(TODO_RE);
    if (todoMatch) {
      findings.push({
        category: 'todo',
        rule: 'todo-comment',
        severity: 'low',
        file: relPath,
        line: lineNumber,
        snippet,
        message: `TODO comment found: ${todoMatch[1]?.trim() || snippet}`,
      });
    }

    if (SENSITIVE_PRINT_RE.test(line)) {
      findings.push({
        category: 'security_sensitive_print',
        rule: 'sensitive-data-in-log',
        severity: 'high',
        file: relPath,
        line: lineNumber,
        snippet,
        message: 'Sensitive data may be exposed via print/log output.',
      });
    } else if (GENERAL_PRINT_RE.test(line)) {
      findings.push({
        category: 'print_call',
        rule: 'avoid-print',
        severity: 'low',
        file: relPath,
        line: lineNumber,
        snippet,
        message: 'Avoid print() calls in production Flutter code.',
      });
    }

    for (const dep of DEPRECATED_APIS) {
      if (dep.pattern.test(line)) {
        findings.push({
          category: 'deprecated_api',
          rule: 'deprecated-flutter-api',
          severity: 'medium',
          file: relPath,
          line: lineNumber,
          snippet,
          message: dep.message,
          meta: {
            api: dep.api,
            replacement: dep.replacement,
          },
        });
      }
    }

    const secretMatch = line.match(HARDCODED_SECRET_RE);
    if (secretMatch) {
      findings.push({
        category: 'security_hardcoded_secret',
        rule: 'hardcoded-secret',
        severity: 'high',
        file: relPath,
        line: lineNumber,
        snippet,
        message: 'Hardcoded secret or token literal detected; move to environment/config.',
        meta: {
          literalValue: secretMatch[2],
        },
      });
    }

    const prefsMatch = line.match(SHARED_PREFS_TOKEN_RE);
    if (prefsMatch) {
      findings.push({
        category: 'security_shared_prefs_token',
        rule: 'token-in-shared-preferences',
        severity: 'high',
        file: relPath,
        line: lineNumber,
        snippet,
        message: `Token/credential "${prefsMatch[2]}" stored in SharedPreferences; use flutter_secure_storage instead.`,
        meta: {
          key: prefsMatch[2],
        },
      });
    }

    const httpMatch = line.match(INSECURE_HTTP_RE);
    if (httpMatch) {
      findings.push({
        category: 'security_http_endpoint',
        rule: 'insecure-http-endpoint',
        severity: 'high',
        file: relPath,
        line: lineNumber,
        snippet,
        message: `Insecure plain http:// endpoint "${httpMatch[2]}" detected; use https://.`,
        meta: {
          url: httpMatch[2],
        },
      });
    }
  }

  return findings;
}

async function collectDartFiles(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    if (IGNORED_DIRS.has(entry.name)) {
      continue;
    }

    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectDartFiles(fullPath)));
    } else if (entry.isFile() && entry.name.endsWith('.dart')) {
      files.push(fullPath);
    }
  }

  return files.sort((a, b) => a.localeCompare(b));
}

export async function runScout(projectDir) {
  const resolvedRoot = path.resolve(projectDir);
  const findings = [];

  const pubspecPath = path.join(resolvedRoot, 'pubspec.yaml');
  try {
    await fs.access(pubspecPath);
    findings.push(...(await scanPubspec(pubspecPath, resolvedRoot)));
  } catch {
    // No pubspec.yaml present at project root
  }

  const dartFiles = await collectDartFiles(resolvedRoot);
  for (const filePath of dartFiles) {
    findings.push(...(await scanDartFile(filePath, resolvedRoot)));
  }

  const indexed = findings.map((finding, index) => ({
    id: `scout-${String(index + 1).padStart(3, '0')}`,
    ...finding,
  }));

  let sonarQualityGateStatus = 'OK';
  let sonarError = null;
  try {
    const sonarData = await fetchSonarQubeData();
    sonarQualityGateStatus = sonarData.qualityGateStatus;
    sonarError = sonarData.error;
    if (sonarData.issues && sonarData.issues.length > 0) {
      for (const sqIssue of sonarData.issues) {
        indexed.push({
          ...sqIssue,
          id: `sonarqube-${indexed.length + 1}`,
        });
      }
    }
  } catch (err) {
    sonarError = err instanceof Error ? err.message : String(err);
  }

  const byCategory = {};
  for (const item of indexed) {
    byCategory[item.category] = (byCategory[item.category] ?? 0) + 1;
  }

  return {
    agent: 'scout',
    projectDir: resolvedRoot,
    scannedAt: new Date().toISOString(),
    stats: {
      totalFindings: indexed.length,
      dartFilesScanned: dartFiles.length,
      byCategory,
      sonarQualityGateStatus,
      sonarError,
    },
    findings: indexed,
  };
}
