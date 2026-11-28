import {randomBytes} from 'node:crypto';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';

const appData = process.env.LOCALAPPDATA || join(homedir(), '.config');
const configDirectory = join(appData, 'ScratchAgentMCP');
const configPath = join(configDirectory, 'config.json');
const tokenPath = join(configDirectory, 'pairing-token.txt');

await mkdir(configDirectory, {recursive: true});

let config;
try {
    config = JSON.parse(await readFile(configPath, 'utf8'));
} catch {
    config = {};
}

if (process.argv.includes('--rotate') || typeof config.token !== 'string' || config.token.length < 32) {
    config.token = randomBytes(32).toString('hex');
}
if (!Number.isInteger(config.port) || config.port < 1024 || config.port > 65535) {
    config.port = 4317;
}

await writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`, {mode: 0o600});
await writeFile(tokenPath, config.token, {mode: 0o600});

console.log('Scratch Agent MCP is paired locally.');
console.log(`Config: ${configPath}`);
console.log(`Token file: ${tokenPath}`);
console.log('\nPaste this pairing token into the extension Settings page:');
console.log(config.token);
console.log('\nThen add the MCP server to your agent using the command shown in README.md.');
