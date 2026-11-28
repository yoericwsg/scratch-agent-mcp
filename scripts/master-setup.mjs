import {spawn, spawnSync} from 'node:child_process';
import {copyFile, mkdir, readFile, writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {homedir, platform} from 'node:os';
import {basename, dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {configDirectory} from '../src/config.mjs';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(SCRIPT_DIR, '..');
const SERVER_PATH = join(ROOT, 'src', 'server.mjs');
const SETUP_PATH = join(SCRIPT_DIR, 'setup.mjs');
const EXTENSION_PATH = join(ROOT, 'extension');
const APP_DATA = process.env.LOCALAPPDATA || join(homedir(), '.config');
const CONFIG_DIR = configDirectory();
const INTEGRATION_DIR = join(CONFIG_DIR, 'integrations');
const BACKUP_DIR = join(CONFIG_DIR, 'backups');
const LOCAL_CONFIG_PATH = join(CONFIG_DIR, 'config.json');

const isWindows = platform() === 'win32';
const yesValues = new Set(['y', 'yes', 'true', '1']);

function print(message = '') {
    process.stdout.write(`${message}\n`);
}

function ask(question, defaultValue = false) {
    const suffix = defaultValue ? ' [Y/n] ' : ' [y/N] ';
    process.stdout.write(question + suffix);
    return new Promise(resolveAnswer => {
        process.stdin.once('data', chunk => {
            const answer = String(chunk).trim().toLowerCase();
            resolveAnswer(answer ? yesValues.has(answer) : defaultValue);
        });
    });
}

async function choose(question, options) {
    print(question);
    options.forEach((option, index) => print(`  ${index + 1}. ${option.label}`));
    process.stdout.write('Choose numbers separated by commas, or press Enter to skip: ');
    const answer = await new Promise(resolveAnswer => process.stdin.once('data', chunk => resolveAnswer(String(chunk).trim())));
    if (!answer) return [];
    return [...new Set(answer.split(',').map(value => Number.parseInt(value.trim(), 10) - 1))]
        .filter(index => Number.isInteger(index) && index >= 0 && index < options.length)
        .map(index => options[index].key);
}

function commandOnPath(name) {
    const lookup = isWindows ? 'where.exe' : 'which';
    const result = spawnSync(lookup, [name], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']});
    if (result.status !== 0) return null;
    const first = String(result.stdout || '').split(/\r?\n/).map(value => value.trim()).find(Boolean);
    return first || null;
}

function firstExisting(...paths) {
    return paths.find(path => path && existsSync(path)) || null;
}

function detectClients() {
    const home = homedir();
    const local = process.env.LOCALAPPDATA || '';
    const appData = process.env.APPDATA || '';
    const programFiles = process.env.ProgramFiles || '';
    const programFilesX86 = process.env['ProgramFiles(x86)'] || '';
    const clients = [
        {
            key: 'codex',
            label: 'Codex CLI',
            command: commandOnPath('codex'),
            foundByPath: firstExisting(join(home, '.codex'))
        },
        {
            key: 'opencode',
            label: 'OpenCode',
            command: commandOnPath('opencode'),
            foundByPath: firstExisting(join(home, '.config', 'opencode'), join(appData, 'opencode'))
        },
        {
            key: 'claude-code',
            label: 'Claude Code',
            command: commandOnPath('claude'),
            foundByPath: firstExisting(join(home, '.claude.json'), join(home, '.claude'))
        },
        {
            key: 'claude-desktop',
            label: 'Claude Desktop / compatible MCP config',
            command: null,
            foundByPath: firstExisting(join(appData, 'Claude'), join(appData, 'Claude', 'claude_desktop_config.json'))
        },
        {
            key: 'cursor',
            label: 'Cursor',
            command: commandOnPath('cursor'),
            foundByPath: firstExisting(join(local, 'Programs', 'Cursor', 'Cursor.exe'), join(local, 'Programs', 'cursor', 'Cursor.exe'))
        },
        {
            key: 'antigravity',
            label: 'Antigravity IDE (manual MCP settings)',
            command: commandOnPath('antigravity') || commandOnPath('antigravity.exe'),
            foundByPath: firstExisting(
                join(local, 'Programs', 'Antigravity', 'Antigravity.exe'),
                join(local, 'Programs', 'AntigravityIDE', 'Antigravity.exe'),
                join(programFiles, 'Antigravity', 'Antigravity.exe')
            )
        },
        {
            key: 'browser',
            label: 'Chrome/Edge browser extension (manual load)',
            command: commandOnPath('chrome') || commandOnPath('msedge'),
            foundByPath: firstExisting(
                join(local, 'Google', 'Chrome', 'Application', 'chrome.exe'),
                join(local, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
                join(programFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
                join(programFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
                join(programFilesX86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
                join(programFilesX86, 'Microsoft', 'Edge', 'Application', 'msedge.exe')
            )
        }
    ];
    return clients.filter(client => client.command || client.foundByPath);
}

function serverEntry() {
    return {command: process.execPath, args: [SERVER_PATH]};
}

export function mergeMcpServers(config, serverName = 'scratch-agent') {
    return {
        ...config,
        mcpServers: {
            ...(config.mcpServers || {}),
            [serverName]: serverEntry()
        }
    };
}

export function mergeOpenCodeServer(config, serverName = 'scratch-agent') {
    return {
        ...config,
        mcp: {
            ...(config.mcp || {}),
            servers: {
                ...(config.mcp?.servers || {}),
                [serverName]: {
                    type: 'local',
                    command: [process.execPath, SERVER_PATH],
                    protocol: 'legacy'
                }
            }
        }
    };
}

function jsonText(value) {
    return `${JSON.stringify(value, null, 2)}\n`;
}

async function readJson(path) {
    if (!existsSync(path)) return {};
    try {
        const value = JSON.parse(await readFile(path, 'utf8'));
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('root must be a JSON object');
        return value;
    } catch (error) {
        throw new Error(`Could not read ${path}: ${error.message}`);
    }
}

function stamp() {
    return new Date().toISOString().replace(/[:.]/g, '-');
}

async function backup(path) {
    if (!existsSync(path)) return null;
    const destination = join(BACKUP_DIR, stamp(), basename(path));
    await mkdir(dirname(destination), {recursive: true});
    await copyFile(path, destination);
    return destination;
}

async function writeJsonConfig(path, value, dryRun) {
    if (dryRun) {
        print(`  [dry-run] would update ${path}`);
        return path;
    }
    const backupPath = await backup(path);
    await mkdir(dirname(path), {recursive: true});
    await writeFile(path, jsonText(value), 'utf8');
    if (backupPath) print(`  Backup: ${backupPath}`);
    return path;
}

function tomlString(value) {
    return JSON.stringify(String(value));
}

async function writeSnippet(name, text, dryRun) {
    const path = join(INTEGRATION_DIR, name);
    if (dryRun) {
        print(`  [dry-run] would write ${path}`);
        return path;
    }
    await mkdir(INTEGRATION_DIR, {recursive: true});
    await writeFile(path, text, 'utf8');
    return path;
}

async function configureClient(key, detected, dryRun) {
    if (key === 'browser') {
        print('  Browser extension setup is manual by design.');
        print(`  Load unpacked from: ${EXTENSION_PATH}`);
        return null;
    }

    if (key === 'cursor') {
        const path = join(ROOT, '.cursor', 'mcp.json');
        const config = mergeMcpServers(await readJson(path));
        return writeJsonConfig(path, config, dryRun);
    }

    if (key === 'opencode') {
        const path = join(ROOT, 'opencode.json');
        const config = mergeOpenCodeServer(await readJson(path));
        return writeJsonConfig(path, config, dryRun);
    }

    if (key === 'claude-desktop') {
        const path = join(process.env.APPDATA || join(homedir(), '.config'), 'Claude', 'claude_desktop_config.json');
        const config = mergeMcpServers(await readJson(path));
        return writeJsonConfig(path, config, dryRun);
    }

    if (key === 'codex') {
        const path = await writeSnippet('codex-mcp.toml', [
            '# Add this block to your Codex config, usually ~/.codex/config.toml.',
            '# The wizard writes a snippet instead of trying to rewrite TOML.',
            '',
            '[mcp_servers.scratch-agent]',
            `command = ${tomlString(process.execPath)}`,
            `args = [${tomlString(SERVER_PATH)}]`,
            ''
        ].join('\n'), dryRun);
        if (detected.command && !dryRun && await ask('Run Codex MCP registration now?', false)) {
            const result = spawnSync(detected.command, ['mcp', 'add', 'scratch-agent', '--', process.execPath, SERVER_PATH], {stdio: 'inherit'});
            print(result.status === 0 ? '  Codex registration completed.' : `  Codex registration exited with ${result.status}.`);
        }
        return path;
    }

    if (key === 'claude-code') {
        const path = await writeSnippet('claude-code-mcp.txt', [
            'Reviewable Claude Code command:',
            `claude mcp add --transport stdio scratch-agent -- ${process.execPath} ${SERVER_PATH}`,
            '',
            'The server reads the local pairing config; no token is written into this command.'
        ].join('\n'), dryRun);
        if (detected.command && !dryRun && await ask('Run Claude Code MCP registration now?', false)) {
            const result = spawnSync(detected.command, ['mcp', 'add', '--transport', 'stdio', 'scratch-agent', '--', process.execPath, SERVER_PATH], {stdio: 'inherit'});
            print(result.status === 0 ? '  Claude Code registration completed.' : `  Claude Code registration exited with ${result.status}.`);
        }
        return path;
    }

    if (key === 'antigravity') {
        return writeSnippet('antigravity-mcp.json', jsonText(mergeMcpServers({})), dryRun);
    }

    return writeSnippet('generic-mcp.json', jsonText(mergeMcpServers({})), dryRun);
}

function openPath(path) {
    if (isWindows) return spawn('explorer.exe', [path], {detached: true, stdio: 'ignore'}).unref();
    const opener = platform() === 'darwin' ? 'open' : 'xdg-open';
    return spawn(opener, [path], {detached: true, stdio: 'ignore'}).unref();
}

function openBrowserExtensions() {
    if (isWindows) return spawn('cmd.exe', ['/d', '/c', 'start', '', 'chrome://extensions'], {detached: true, stdio: 'ignore'}).unref();
    const opener = platform() === 'darwin' ? 'open' : 'xdg-open';
    return spawn(opener, ['chrome://extensions'], {detached: true, stdio: 'ignore'}).unref();
}

function startBridge(dryRun) {
    if (dryRun) {
        print(`  [dry-run] would start ${SERVER_PATH}`);
        return;
    }
    const child = spawn(process.execPath, [SERVER_PATH, '--standalone'], {
        cwd: ROOT,
        detached: true,
        stdio: 'ignore'
    });
    child.unref();
    print('  Standalone MCP bridge started in the background.');
}

function runPairingSetup(dryRun) {
    if (dryRun) {
        print('  [dry-run] would run scripts/setup.mjs without rotating the token.');
        return true;
    }
    const result = spawnSync(process.execPath, [SETUP_PATH], {cwd: ROOT, stdio: 'inherit'});
    return result.status === 0;
}

async function main() {
    const dryRun = process.argv.includes('--dry-run');
    print('============================================================');
    print(' Scratch Agent MCP — ADVANCED / RISKY MASTER SETUP');
    print(' (c) reserved vortex studios');
    print('============================================================');
    print('This command can create a local pairing token, update selected MCP');
    print('client configuration, open the unpacked extension folder, and start');
    print('a background bridge. Review every prompt. Do not run an untrusted copy');
    print('as administrator, and never commit your local token.');
    if (dryRun) print('DRY RUN: no files will be changed and no process will start.');
    if (!dryRun && !(await ask('Continue with advanced setup?', false))) {
        print('Cancelled. No changes were made.');
        return 0;
    }

    const clients = detectClients();
    print('');
    print('Detected integrations (only detected items are shown):');
    if (clients.length) clients.forEach(client => print(`  - ${client.label}`));
    else print('  None of the supported clients were found on this machine.');

    if (!runPairingSetup(dryRun)) {
        print('Pairing setup failed. Stop here and fix the output above.');
        return 1;
    }

    const options = [...clients];
    if (!options.some(client => client.key === 'browser')) options.push({key: 'browser', label: 'Browser extension (manual load)'});
    options.push({key: 'generic', label: 'Other MCP client (generic config snippet)'});
    const selected = dryRun ? options.map(option => option.key) : await choose('Select what to configure:', options);
    const selectedForConfig = selected.filter(key => key !== 'browser');

    if (selected.includes('browser')) {
        print('');
        print('BROWSER EXTENSION — MANUAL INSTALL REQUIRED');
        print('  1. Open chrome://extensions (or edge://extensions).');
        print('  2. Enable Developer mode.');
        print(`  3. Click Load unpacked and select: ${EXTENSION_PATH}`);
        print('  4. Open the extension Settings page and paste the token from setup.');
        if (!dryRun && await ask('Open the extension folder now?', true)) openPath(EXTENSION_PATH);
        if (!dryRun && await ask('Open the browser extensions page now?', true)) openBrowserExtensions();
    }

    if (selectedForConfig.length && (dryRun || await ask('Apply the selected MCP client setup?', false))) {
        for (const key of selectedForConfig) {
            const detected = clients.find(client => client.key === key) || {key, label: key};
            try {
                const result = await configureClient(key, detected, dryRun);
                if (result) print(`  Ready: ${result}`);
            } catch (error) {
                print(`  Could not configure ${detected.label}: ${error.message}`);
                print('  No retry was attempted; inspect the config and backup before continuing.');
            }
        }
    }

    if (dryRun || await ask('Start a standalone bridge process now?', true)) startBridge(dryRun);
    print('');
    print('Next steps:');
    print('  1. Open a Scratch or TurboWarp project and choose Scripts/Code.');
    print('  2. Pair the unpacked extension using the token from setup.');
    print('  3. Restart the selected AI client after changing its MCP config.');
    print('  4. Keep edit/playback permissions off until you are ready to test.');
    print(`Backups, when created, are stored outside the repo at: ${BACKUP_DIR}`);
    return 0;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isMain) process.exitCode = await main();
