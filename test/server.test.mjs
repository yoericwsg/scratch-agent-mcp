import test, {before, after} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {mkdtemp, mkdir, rm, writeFile} from 'node:fs/promises';
import {join, dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';

const projectRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const token = 'test-token-' + 'a'.repeat(48);
let testDirectory;
let port;
let child;
let stdoutBuffer = '';
let stderrBuffer = '';
const rpcWaiters = new Map();
let readyResolve;
const readyPromise = new Promise(resolve => { readyResolve = resolve; });

function handleStdout(chunk) {
    stdoutBuffer += chunk;
    let newline;
    while ((newline = stdoutBuffer.indexOf('\n')) >= 0) {
        const line = stdoutBuffer.slice(0, newline).trim();
        stdoutBuffer = stdoutBuffer.slice(newline + 1);
        if (!line) continue;
        const response = JSON.parse(line);
        const waiter = rpcWaiters.get(response.id);
        if (waiter) {
            rpcWaiters.delete(response.id);
            waiter(response);
        }
    }
}

function sendRpc(method, params = {}) {
    const id = randomUUID();
    const response = new Promise((resolve, reject) => {
        const timeout = setTimeout(() => {
            rpcWaiters.delete(id);
            reject(new Error(`Timed out waiting for MCP method ${method}. stderr: ${stderrBuffer}`));
        }, 5000);
        rpcWaiters.set(id, value => {
            clearTimeout(timeout);
            resolve(value);
        });
    });
    child.stdin.write(`${JSON.stringify({jsonrpc: '2.0', id, method, params})}\n`);
    return response;
}

async function reservePort() {
    const probe = createServer();
    await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
    const address = probe.address();
    const result = address.port;
    await new Promise((resolve, reject) => probe.close(error => error ? reject(error) : resolve()));
    return result;
}

before(async () => {
    const tempParent = join(tmpdir(), 'opencode');
    await mkdir(tempParent, {recursive: true});
    testDirectory = await mkdtemp(join(tempParent, 'scratch-mcp-test-'));
    await mkdir(join(testDirectory, 'ScratchAgentMCP'), {recursive: true});
    port = await reservePort();
    await writeFile(join(testDirectory, 'ScratchAgentMCP', 'config.json'), JSON.stringify({token, port}));

    child = spawn(process.execPath, [join(projectRoot, 'src', 'server.mjs')], {
        cwd: projectRoot,
        env: {...process.env, LOCALAPPDATA: testDirectory, SCRATCH_MCP_TOKEN: token, SCRATCH_MCP_PORT: String(port)},
        stdio: ['pipe', 'pipe', 'pipe']
    });
    child.stdout.setEncoding('utf8').on('data', handleStdout);
    child.stderr.setEncoding('utf8').on('data', chunk => {
        stderrBuffer += chunk;
        if (stderrBuffer.includes('Waiting for MCP requests on stdio.')) readyResolve();
    });
    await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error(`MCP server did not start: ${stderrBuffer}`)), 5000);
        readyPromise.then(() => {
            clearTimeout(timeout);
            resolve();
        }, reject);
    });
});

after(async () => {
    if (child && child.exitCode === null) {
        child.stdin.end();
        await new Promise(resolve => {
            const timeout = setTimeout(() => {
                child.kill();
                resolve();
            }, 3000);
            child.once('exit', () => {
                clearTimeout(timeout);
                resolve();
            });
        });
    }
    if (testDirectory) await rm(testDirectory, {recursive: true, force: true});
});

test('implements MCP initialization and lists the available Scratch tools', async () => {
    const initialized = await sendRpc('initialize', {protocolVersion: '2025-03-26', capabilities: {}, clientInfo: {name: 'test-client', version: '1'}});
    assert.equal(initialized.result.serverInfo.name, 'scratch-agent-mcp');
    assert.equal(initialized.result.protocolVersion, '2025-03-26');

    const listed = await sendRpc('tools/list');
    assert.deepEqual(listed.result.tools.map(tool => tool.name), [
        'scratch_status',
        'scratch_inspect_workspace',
        'scratch_create_variable',
        'scratch_build_script',
        'scratch_start_project',
        'scratch_stop_project',
        'scratch_set_turbo_mode'
    ]);
});

test('rejects invalid pairing tokens on the local bridge', async () => {
    const response = await fetch(`http://127.0.0.1:${port}/v1/ping`, {
        headers: {Authorization: 'Bearer invalid-token'}
    });
    assert.equal(response.status, 401);
});

test('routes a tool call through the paired extension bridge and returns its result', async () => {
    const bridgeUrl = `http://127.0.0.1:${port}`;
    const headers = {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'};
    const extensionPoll = fetch(`${bridgeUrl}/v1/next`, {headers: {Authorization: `Bearer ${token}`}});
    let extensionConnected = false;
    const healthDeadline = Date.now() + 3000;
    while (!extensionConnected && Date.now() < healthDeadline) {
        const ping = await fetch(`${bridgeUrl}/v1/ping`, {headers: {Authorization: `Bearer ${token}`}});
        extensionConnected = (await ping.json()).extensionConnected;
        if (!extensionConnected) await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.equal(extensionConnected, true, 'extension poll should register with the bridge');
    const toolCall = sendRpc('tools/call', {name: 'scratch_status', arguments: {}});
    const polled = await (await extensionPoll).json();
    assert.equal(polled.command.action, 'get_status');

    const expectedResult = {connected: true, editor: 'TurboWarp', currentTarget: 'Sprite1'};
    const reply = await fetch(`${bridgeUrl}/v1/reply`, {
        method: 'POST',
        headers,
        body: JSON.stringify({id: polled.command.id, result: expectedResult})
    });
    assert.equal(reply.status, 200);
    const response = await toolCall;
    assert.deepEqual(JSON.parse(response.result.content[0].text), expectedResult);
    assert.equal(response.result.isError, undefined);
});
