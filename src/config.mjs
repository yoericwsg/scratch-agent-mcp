import {randomBytes, randomUUID} from 'node:crypto';
import {mkdir, readFile, writeFile, rename, chmod} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';
export const VERSION = '1.10.0-beta';
export function configDirectory(env = process.env) {
    return env.SCRATCH_AGENT_CONFIG_DIR || join(env.LOCALAPPDATA || join(env.HOME || homedir(), '.config'), 'ScratchAgentMCP');
}
export function validateConfig(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Config must be an object. Run setup to repair it.');
    if (typeof value.token !== 'string' || !/^[\w-]{32,256}$/.test(value.token)) throw new Error('Invalid pairing token. Run setup --rotate-token.');
    if (!Number.isInteger(value.port) || value.port < 1024 || value.port > 65535) throw new Error('Bridge port must be 1024–65535.');
    if (value.clientId !== undefined && !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value.clientId)) throw new Error('Invalid clientId. Restore your config backup.');
    return value;
}
export async function readConfig(directory = configDirectory()) {
    try { return validateConfig(JSON.parse(await readFile(join(directory, 'config.json'), 'utf8'))); }
    catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}
export async function saveConfig(config, directory = configDirectory()) {
    validateConfig(config);
    await mkdir(directory, {recursive: true, mode: 0o700});
    const temp = join(directory, `config.${randomUUID()}.tmp`);
    await writeFile(temp, `${JSON.stringify(config, null, 2)}\n`, {mode: 0o600});
    await rename(temp, join(directory, 'config.json'));
    await chmod(join(directory, 'config.json'), 0o600);
}
export async function ensureConfig({directory = configDirectory(), rotate = false, dryRun = false} = {}) {
    const previous = await readConfig(directory);
    const config = {...(previous || {}), token: rotate || !previous ? randomBytes(32).toString('hex') : previous.token, clientId: previous?.clientId || randomUUID(), port: previous?.port || 4317};
    if (!dryRun) {
        await saveConfig(config, directory);
        await writeFile(join(directory, 'pairing-token.txt'), config.token, {mode: 0o600});
        await chmod(join(directory, 'pairing-token.txt'), 0o600);
    }
    return config;
}
