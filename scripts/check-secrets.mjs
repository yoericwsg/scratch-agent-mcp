import {spawnSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const tracked = spawnSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], {cwd: root, encoding: 'utf8'});
if (tracked.status !== 0) throw new Error('Secret check requires a Git checkout.');
const releasePath = path => /^(?:src\/|extension\/|scripts\/|test\/|e2e\/|installer\/|docs\/|\.github\/|README\.md$|CHANGELOG\.md$|SECURITY\.md$|CONTRIBUTING\.md$|INTEGRATIONS\.md$|ADVANCED-SETUP\.md$|setup\.py$|package(?:-lock)?\.json$|playwright\.config\.mjs$|pytest\.ini$|requirements-dev\.txt$|\.gitignore$|LICENSE$|master-setup\.bat$)/.test(path);
const findings = [];
let checked = 0;
for (const path of tracked.stdout.split('\0').filter(p => p && releasePath(p))) {
    if (/(?:^|\/)(?:config\.json|pairing-token\.txt|\.env(?:\..*)?|opencode\.json)$/.test(path)) { findings.push(`${path}: generated local state`); continue; }
    const content = await readFile(new URL('../' + path, import.meta.url), 'utf8');
    checked++;
    if (/github_pat_[A-Za-z0-9_]{40,}|gh[pousr]_[A-Za-z0-9]{30,}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(content)) findings.push(`${path}: possible embedded credential`);
    if (/["'](?:token|bridgeToken|SCRATCH_MCP_TOKEN)["']\s*:\s*["'][A-Za-z0-9_-]{32,}["']/.test(content)) findings.push(`${path}: possible literal pairing token`);
}
if (findings.length) throw new Error('Secret candidates (values withheld):\n' + findings.join('\n'));
console.log(`Secret-pattern / generated-state check passed (${checked} release files; no credential values printed).`);
