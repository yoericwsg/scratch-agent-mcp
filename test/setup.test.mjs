import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtemp, mkdir, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const projectRoot = dirname(dirname(fileURLToPath(import.meta.url)));

test('setup creates a persistent local token and supports token rotation', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'scratch-agent-setup-test-'));
    const appData = join(directory, 'appdata');
    await mkdir(appData, {recursive: true});
    const env = {...process.env, LOCALAPPDATA: appData, SCRATCH_AGENT_CONFIG_DIR: join(appData, 'ScratchAgentMCP')};
    const setupFile = join(projectRoot, 'scripts', 'setup.mjs');
    try {
        const first = spawnSync(process.execPath, [setupFile], {encoding: 'utf8', env});
        assert.equal(first.status, 0, first.stderr);
        const configPath = join(appData, 'ScratchAgentMCP', 'config.json');
        const tokenPath = join(appData, 'ScratchAgentMCP', 'pairing-token.txt');
        const initial = JSON.parse(await readFile(configPath, 'utf8'));
        assert.match(initial.token, /^[a-f0-9]{64}$/);
        assert.equal(await readFile(tokenPath, 'utf8'), initial.token);
        assert.ok(first.stdout.includes(initial.token));

        const second = spawnSync(process.execPath, [setupFile], {encoding: 'utf8', env});
        assert.equal(second.status, 0, second.stderr);
        assert.equal(JSON.parse(await readFile(configPath, 'utf8')).token, initial.token);

        const rotated = spawnSync(process.execPath, [setupFile, '--rotate'], {encoding: 'utf8', env});
        assert.equal(rotated.status, 0, rotated.stderr);
        const nextConfig = JSON.parse(await readFile(configPath, 'utf8'));
        assert.notEqual(nextConfig.token, initial.token);
        assert.equal(await readFile(tokenPath, 'utf8'), nextConfig.token);
    } finally {
        await rm(directory, {recursive: true, force: true});
    }
});
