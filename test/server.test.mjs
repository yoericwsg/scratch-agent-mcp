import test, {before, after} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer, request as httpRequest} from 'node:http';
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
        env: {...process.env, SCRATCH_AGENT_CONFIG_DIR: join(testDirectory, 'ScratchAgentMCP'), LOCALAPPDATA: testDirectory, SCRATCH_MCP_TOKEN: token, SCRATCH_MCP_PORT: String(port), SCRATCH_MCP_COMMAND_TTL_MS: '1000'},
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
    assert.deepEqual(listed.result.tools.slice(0, 7).map(tool => tool.name), [
        'scratch_status',
        'scratch_inspect_workspace',
        'scratch_create_variable',
        'scratch_build_script',
        'scratch_start_project',
        'scratch_stop_project',
        'scratch_set_turbo_mode'
    ]);
    assert.equal(listed.result.tools.length, 23);
    for (const tool of listed.result.tools) assert.equal(tool.inputSchema.additionalProperties, false);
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
    const actual = JSON.parse(response.result.content[0].text);
    for (const [key, value] of Object.entries(expectedResult)) assert.equal(actual[key], value);
    assert.match(actual.clientId, /^[a-f0-9-]{36}$/);
    assert.equal(actual.serverVersion, '1.10.0-beta');
    assert.equal(actual.connectionState, 'connected');
    assert.equal(response.result.isError, undefined);
});

const bridgeHeaders = () => ({Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'});
test('health reports stable identity, version, uptime and editor connection', async () => {
    const response = await fetch(`http://127.0.0.1:${port}/v1/health`, {headers: bridgeHeaders()});
    const state = await response.json();
    assert.equal(state.serverVersion, '1.10.0-beta'); assert.equal(state.editorConnected, true);
    assert.match(state.clientId, /^[\da-f-]{36}$/); assert.ok(state.uptime >= 0);
});
test('rejects web origins, DNS-rebinding host headers and malformed JSON', async () => {
    for (const headers of [{...bridgeHeaders(), Origin: 'https://scratch.mit.edu'}]) {
        assert.equal((await fetch(`http://127.0.0.1:${port}/v1/ping`, {headers})).status, 403);
    }
    const rebindingStatus = await new Promise((resolve, reject) => {
        const request = httpRequest({hostname: '127.0.0.1', port, path: '/v1/ping', headers: {...bridgeHeaders(), Host: 'evil.example'}}, response => { response.resume(); resolve(response.statusCode); });
        request.on('error', reject); request.end();
    });
    assert.equal(rebindingStatus, 403);
    assert.equal((await fetch(`http://127.0.0.1:${port}/v1/reply`, {method: 'POST', headers: bridgeHeaders(), body: '{'})).status, 400);
    const preflight = await fetch(`http://127.0.0.1:${port}/v1/next`, {method: 'OPTIONS', headers: {Origin: `chrome-extension://${'a'.repeat(32)}`}});
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), `chrome-extension://${'a'.repeat(32)}`);
});
test('validates all tool arguments before enqueueing', async () => {
    for (const [name, args] of [['scratch_status', {unexpected: true}], ['scratch_delete_blocks', {blockId: 'x', confirm: false}], ['scratch_set_turbo_mode', {enabled: 'true'}], ['scratch_move_blocks', {blockId: 'x', parentId: 'y', detach: true}]]) {
        const response = await sendRpc('tools/call', {name, arguments: args}); assert.equal(response.result.isError, true);
    }
});
test('expired commands cannot remain in the queue or accept late replies', async () => {
    const response = await sendRpc('tools/call', {name: 'scratch_status', arguments: {}});
    assert.equal(JSON.parse(response.result.content[0].text).code, 'COMMAND_EXPIRED');
    await assert.rejects(fetch(`http://127.0.0.1:${port}/v1/next`, {headers: bridgeHeaders(), signal: AbortSignal.timeout(150)}), /abort|timeout/i);
});
test('cancellation removes delivered and queued operations', async () => {
    const id = randomUUID();
    let receive;
    const reply = new Promise(resolve => { receive = resolve; }); rpcWaiters.set(id, receive);
    child.stdin.write(`${JSON.stringify({jsonrpc: '2.0', id, method: 'tools/call', params: {name: 'scratch_status', arguments: {}}})}\n`);
    const polled = await (await fetch(`http://127.0.0.1:${port}/v1/next`, {headers: bridgeHeaders()})).json();
    child.stdin.write(`${JSON.stringify({jsonrpc: '2.0', method: 'notifications/cancelled', params: {requestId: id}})}\n`);
    const response = await reply; assert.equal(JSON.parse(response.result.content[0].text).code, 'CANCELLED');
    const active = await (await fetch(`http://127.0.0.1:${port}/v1/commands/${polled.command.id}`, {headers: bridgeHeaders()})).json(); assert.equal(active.active, false);
    assert.equal((await fetch(`http://127.0.0.1:${port}/v1/reply`, {method: 'POST', headers: bridgeHeaders(), body: JSON.stringify({id: polled.command.id, result: {}})})).status, 410);
});
test('idempotency keys replay results and reject changed arguments', async () => {
    const args = {name: 'score', idempotencyKey: randomUUID()};
    const call = sendRpc('tools/call', {name: 'scratch_create_variable', arguments: args});
    const poll = await (await fetch(`http://127.0.0.1:${port}/v1/next`, {headers: bridgeHeaders()})).json();
    await fetch(`http://127.0.0.1:${port}/v1/reply`, {method: 'POST', headers: bridgeHeaders(), body: JSON.stringify({id: poll.command.id, result: {created: true, id: 'score-id'}})});
    const first = await call;
    const second = await sendRpc('tools/call', {name: 'scratch_create_variable', arguments: args}); assert.deepEqual(second.result, first.result);
    const conflict = await sendRpc('tools/call', {name: 'scratch_create_variable', arguments: {...args, name: 'different'}}); assert.equal(JSON.parse(conflict.result.content[0].text).code, 'IDEMPOTENCY_CONFLICT');
});
test('unknown RPC methods and malformed JSON return protocol errors', async () => {
    assert.equal((await sendRpc('missing/method')).error.code, -32601);
    assert.deepEqual((await sendRpc('ping')).result, {});
});
