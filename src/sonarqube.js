import https from 'node:https';

function fetchJson(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'FlutterNightWatch/1.0' } }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          reject(new Error(`HTTP status ${res.statusCode} from ${url}`));
          return;
        }
        try {
          resolve(JSON.parse(data));
        } catch (err) {
          reject(new Error(`Failed to parse JSON from ${url}: ${err.message}`));
        }
      });
    });
    req.on('error', reject);
    req.setTimeout(10000, () => {
      req.destroy(new Error(`Timeout fetching ${url}`));
    });
  });
}

export async function fetchSonarQubeData({
  projectKey = 'k-karthick-raja_flutter-night-watch',
  organization = 'k-karthick-raja',
  baseUrl = 'https://sonarcloud.io',
} = {}) {
  const issuesUrl = `${baseUrl}/api/issues/search?componentKeys=${encodeURIComponent(projectKey)}&resolved=false`;
  const qgUrl = `${baseUrl}/api/qualitygates/project_status?projectKey=${encodeURIComponent(projectKey)}`;

  let issues = [];
  let qualityGateStatus = 'UNKNOWN';
  let error = null;

  try {
    const issuesData = await fetchJson(issuesUrl);
    if (issuesData && Array.isArray(issuesData.issues)) {
      issues = issuesData.issues.map((issue, idx) => {
        const component = issue.component || issue.project || projectKey;
        // component format is usually projectKey:lib/main.dart or similar
        let file = issue.component ? issue.component.replace(new RegExp(`^${projectKey}:`), '') : 'lib/main.dart';
        if (!file || file === component) {
          file = 'lib/main.dart';
        }
        return {
          id: `sonarqube-${issue.key || idx}`,
          category: 'sonarqube_issue',
          rule: issue.rule || 'sonarqube-rule',
          severity: mapSonarSeverity(issue.severity),
          file,
          line: issue.line || 1,
          snippet: issue.message || 'SonarQube finding',
          message: `[SonarQube] ${issue.message || issue.rule}`,
          meta: {
            sonarKey: issue.key,
            type: issue.type,
            effort: issue.effort,
          },
        };
      });
    }
  } catch (err) {
    error = `SonarQube issues fetch failed: ${err.message}`;
  }

  try {
    const qgData = await fetchJson(qgUrl);
    if (qgData && qgData.projectStatus && qgData.projectStatus.status) {
      qualityGateStatus = qgData.projectStatus.status; // e.g. "OK", "ERROR"
    }
  } catch (err) {
    const qgErr = `SonarQube quality gate fetch failed: ${err.message}`;
    error = error ? `${error}; ${qgErr}` : qgErr;
  }

  return {
    issues,
    qualityGateStatus,
    error,
  };
}

function mapSonarSeverity(sonarSeverity) {
  switch ((sonarSeverity || '').toUpperCase()) {
    case 'BLOCKER':
    case 'CRITICAL':
      return 'high';
    case 'MAJOR':
      return 'medium';
    case 'MINOR':
    case 'INFO':
    default:
      return 'low';
  }
}
