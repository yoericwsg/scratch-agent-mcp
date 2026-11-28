import {createServer} from 'node:http';
import {randomUUID, timingSafeEqual, createHash} from 'node:crypto';
import {mkdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {ensureConfig, configDirectory, VERSION} from './config.mjs';
import {TOOLS, PROTOCOL_VERSION, validateAction} from './protocol.mjs';
import {createLogger, structuredError} from './logging.mjs';
import {fail} from './core.mjs';

const log = createLogger();
const directory = configDirectory();
let config;
try {
    // A server must never silently create/rotate pairing credentials.
    const {readConfig, saveConfig} = await import('./config.mjs');
    config = await readConfig(directory);
    if (!config) throw new Error('Pairing config not found. Run node scripts/setup.mjs first.');
    if (!config.clientId) { config = await ensureConfig({directory}); await saveConfig(config, directory); }
} catch (error) { log('error', 'CONFIG_ERROR', structuredError(error)); process.exit(1); }
const token = process.env.SCRATCH_MCP_TOKEN || config.token;
const port = Number(process.env.SCRATCH_MCP_PORT || config.port);
if (!/^[\w-]{32,256}$/.test(token) || !Number.isInteger(port) || port < 1024 || port > 65535) {
    log('error', 'CONFIG_ERROR', {message: 'Invalid token/port override. Run setup and check SCRATCH_MCP_PORT.'}); process.exit(1);
}
const standalone = process.argv.includes('--standalone');
const MAX_BYTES = 8 * 1024 * 1024;
const TTL = Math.max(100, Math.min(120000, Number(process.env.SCRATCH_MCP_COMMAND_TTL_MS) || 60000));
const startedAt = Date.now();
const sessionId = randomUUID();
const pending = new Map();
const rpcPending = new Map();
const dedup = new Map();
let pollWaiter = null;
let lastExtensionPoll = 0;
let editorState = {editorConnected: false};
let lastEditorState = 0;
let shuttingDown = false;

function extensionConnected() { return lastExtensionPoll > 0 && Date.now() - lastExtensionPoll < 45000; }
function health() {
    const extension = extensionConnected();
    const editor = extension && Date.now() - lastEditorState < 45000 && Boolean(editorState.editorConnected);
    return {ok: true, service: 'scratch-agent-mcp', version: VERSION, serverVersion: VERSION, clientId: config.clientId, sessionId, uptime: Math.floor((Date.now() - startedAt) / 1000), extensionConnected: extension, editorConnected: editor, connectionState: !extension ? 'disconnected' : editor ? 'connected' : 'degraded'};
}
function sendJson(response, status, value) {
    if (response.destroyed || response.writableEnded) return;
    response.writeHead(status, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'});
    response.end(JSON.stringify(value));
}
function authorize(request) {
    const candidate = request.headers.authorization?.startsWith('Bearer ') ? request.headers.authorization.slice(7) : '';
    const expected = Buffer.from(token), actual = Buffer.from(candidate);
    return expected.length === actual.length && timingSafeEqual(expected, actual);
}
async function readJson(request) {
    const chunks = []; let bytes = 0;
    if (!(request.headers['content-type'] || '').startsWith('application/json')) fail('CONTENT_TYPE', 'Use application/json.');
    for await (const chunk of request) { bytes += chunk.length; if (bytes > MAX_BYTES) fail('BODY_TOO_LARGE', 'Bridge request exceeds 8 MB.'); chunks.push(chunk); }
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { fail('INVALID_JSON', 'Malformed JSON body.'); }
}
function finish(entry, error, result) {
    if (!entry || !pending.has(entry.command.id)) return;
    clearTimeout(entry.timer);
    pending.delete(entry.command.id);
    if (error) entry.reject(error); else entry.resolve(result);
}
function availableCommand() {
    for (const entry of pending.values()) if (entry.command.expiresAt > Date.now()) return entry.command;
    return null;
}
function flushPoll() {
    const command = availableCommand();
    if (pollWaiter && command) {
        const waiter = pollWaiter; pollWaiter = null; clearTimeout(waiter.timer);
        sendJson(waiter.response, 200, {command, ...health()});
    }
}
function enqueue(action, payload, rpcId) {
    // Queue the first call while pairing/discovery starts. A fast failure here forced
    // manual retries even though the worker was already connecting successfully.
    if (pending.size >= 64) return Promise.reject(Object.assign(new Error('Command queue is full (64). Wait for approvals or cancel outstanding requests.'), {code: 'QUEUE_FULL'}));
    const command = {id: randomUUID(), idempotencyKey: payload.idempotencyKey || randomUUID(), action, payload, createdAt: Date.now(), expiresAt: Date.now() + TTL, sessionId};
    const promise = new Promise((resolve, reject) => {
        const entry = {command, resolve, reject, rpcId};
        entry.timer = setTimeout(() => finish(entry, Object.assign(new Error('Command expired. Check Scripts/Code, permissions and the approval panel before retrying.'), {code: 'COMMAND_EXPIRED'})), TTL);
        pending.set(command.id, entry); flushPoll();
    });
    return promise;
}
async function saveDiagnostic(result) {
    if (!result || typeof result.dataUrl !== 'string' || !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(result.dataUrl)) fail('INVALID_DIAGNOSTIC', 'Editor returned an invalid stage capture.');
    const bytes = Buffer.from(result.dataUrl.split(',')[1], 'base64');
    if (bytes.length > 5 * 1024 * 1024 || bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') fail('INVALID_DIAGNOSTIC', 'Capture is not a bounded PNG.');
    const folder = join(directory, 'diagnostics', randomUUID());
    await mkdir(folder, {recursive: true, mode: 0o700});
    await writeFile(join(folder, 'stage.png'), bytes, {mode: 0o600});
    const metadata = {version: VERSION, capturedAt: new Date().toISOString(), redacted: Boolean(result.redacted), scope: 'stage-only', clientId: config.clientId};
    await writeFile(join(folder, 'metadata.json'), JSON.stringify(metadata, null, 2), {mode: 0o600});
    return {saved: true, directory: folder, ...metadata};
}
const bridge = createServer(async (request, response) => {
    try {
        if (request.headers.host !== `127.0.0.1:${port}`) return sendJson(response, 403, {error: {code: 'HOST_DENIED', message: 'Use the IPv4 loopback bridge URL.'}});
        const origin = request.headers.origin;
        if (origin && !/^chrome-extension:\/\/[a-p]{32}$/.test(origin)) return sendJson(response, 403, {error: {code: 'ORIGIN_DENIED', message: 'Only Chromium extension origins are accepted.'}});
        if (origin) { response.setHeader('Access-Control-Allow-Origin', origin); response.setHeader('Vary', 'Origin'); }
        response.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        response.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
        if (request.method === 'OPTIONS') { response.writeHead(204); return response.end(); }
        if (!authorize(request)) return sendJson(response, 401, {error: {code: 'UNAUTHORIZED', message: 'Pairing token was not accepted. Read your local token file or rotate it and re-pair.'}});
        const url = new URL(request.url, `http://127.0.0.1:${port}`);
        if (request.method === 'GET' && ['/v1/ping', '/v1/health', '/health'].includes(url.pathname)) return sendJson(response, 200, health());
        if (request.method === 'GET' && url.pathname.startsWith('/v1/commands/')) return sendJson(response, 200, {active: pending.has(url.pathname.slice('/v1/commands/'.length)), ...health()});
        if (request.method === 'GET' && url.pathname === '/v1/next') {
            lastExtensionPoll = Date.now();
            if (pollWaiter) return sendJson(response, 409, {error: {code: 'POLL_CONFLICT', message: 'Another extension poll is active. Use one paired browser profile.'}});
            const command = availableCommand();
            if (command) return sendJson(response, 200, {command, ...health()});
            const waiter = {response};
            waiter.timer = setTimeout(() => { if (pollWaiter === waiter) pollWaiter = null; sendJson(response, 200, {command: null, ...health()}); }, 15000);
            response.on('close', () => { clearTimeout(waiter.timer); if (pollWaiter === waiter) pollWaiter = null; });
            pollWaiter = waiter; return;
        }
        if (request.method === 'POST' && url.pathname === '/v1/state') {
            const body = await readJson(request);
            lastExtensionPoll = Date.now(); lastEditorState = Date.now();
            editorState = {editorConnected: body.editorConnected === true};
            return sendJson(response, 200, health());
        }
        if (request.method === 'POST' && url.pathname === '/v1/events') {
            const body = await readJson(request);
            // Accept metadata only: no raw values, names, project contents or screenshots in notifications.
            const event = {type: 'editor-changed', at: Date.now(), blockCount: Math.max(0, Math.min(100000, Number(body.blockCount) || 0)), targetChanged: Boolean(body.targetChanged), dataChanged: Boolean(body.dataChanged)};
            if (!standalone && !shuttingDown) process.stdout.write(`${JSON.stringify({jsonrpc: '2.0', method: 'notifications/message', params: {level: 'info', logger: 'scratch-idle', data: event}})}\n`);
            return sendJson(response, 200, {ok: true});
        }
        if (request.method === 'POST' && url.pathname === '/v1/reply') {
            const body = await readJson(request);
            const entry = typeof body.id === 'string' ? pending.get(body.id) : null;
            if (!entry) return sendJson(response, 410, {error: {code: 'COMMAND_EXPIRED', message: 'Command completed, expired or was cancelled; do not execute it again.'}});
            if (body.error) finish(entry, Object.assign(new Error(typeof body.error === 'string' ? body.error.slice(0, 1000) : String(body.error.message || 'Editor operation failed.').slice(0, 1000)), {code: body.error.code || 'EDITOR_ERROR'}));
            else {
                let result = body.result;
                if (entry.command.action === 'capture_diagnostic') result = await saveDiagnostic(result);
                if (entry.command.action === 'get_status') result = {...result, clientId: config.clientId, sessionId: result?.sessionId || sessionId, serverVersion: VERSION, connectionState: result?.connected ? 'connected' : 'degraded'};
                if (['get_status', 'inspect_workspace'].includes(entry.command.action)) { lastEditorState = Date.now(); editorState.editorConnected = result?.connected !== false; }
                finish(entry, null, result);
            }
            return sendJson(response, 200, {ok: true});
        }
        sendJson(response, 404, {error: {code: 'NOT_FOUND', message: 'Unknown bridge route.'}});
    } catch (error) {
        log('warn', 'BRIDGE_REQUEST_FAILED', {error: structuredError(error)});
        sendJson(response, error.code === 'BODY_TOO_LARGE' ? 413 : 400, {error: structuredError(error)});
    }
});
bridge.requestTimeout = 30000;
bridge.headersTimeout = 10000;
bridge.on('clientError', (_error, socket) => socket.destroy());
bridge.on('error', error => { log('error', 'BRIDGE_LISTEN_FAILED', {message: error.code === 'EADDRINUSE' ? 'Port is in use. Stop the other bridge or change port in config and extension Settings.' : error.message}); shutdown(1); });
bridge.listen(port, '127.0.0.1', () => {
    log('info', 'BRIDGE_READY', {port, clientId: config.clientId, version: VERSION, message: 'Waiting for MCP requests on stdio.'});
});
function canonical(value) { return value && typeof value === 'object' ? JSON.stringify(Array.isArray(value) ? value.map(v => JSON.parse(canonical(v))) : Object.fromEntries(Object.keys(value).sort().map(k => [k, JSON.parse(canonical(value[k]))]))) : JSON.stringify(value); }
async function callTool(name, args, rpcId) {
    const def = TOOLS.find(t => t.name === name);
    if (!def) fail('UNKNOWN_TOOL', `Unknown tool: ${String(name)}.`);
    const payload = validateAction(def.action, args);
    if (def.action === 'create_variable' && payload.type === 'list') { /* the worker independently enforces the list capability */ }
    for (const [key, value] of dedup) if (value.expiresAt < Date.now()) dedup.delete(key);
    const key = payload.idempotencyKey;
    const fingerprint = createHash('sha256').update(canonical({action: def.action, payload})).digest('hex');
    if (key && dedup.has(key)) {
        const prior = dedup.get(key);
        if (prior.fingerprint !== fingerprint) fail('IDEMPOTENCY_CONFLICT', 'This idempotency key was already used with different arguments. Use a new key.');
        return prior.promise;
    }
    const promise = enqueue(def.action, payload, rpcId);
    if (key) {
        if (dedup.size >= 256) {
            const completed = [...dedup].find(([, record]) => record.settled);
            if (completed) dedup.delete(completed[0]);
        }
        const record = {fingerprint, promise, settled: false, expiresAt: Date.now() + 300000};
        dedup.set(key, record);
        void promise.then(() => { record.settled = true; }, () => { record.settled = true; });
    }
    return promise;
}
const rpcError = (id, code, message) => ({jsonrpc: '2.0', id, error: {code, message}});
async function handleRpc(message) {
    if (!message || Array.isArray(message) || message.jsonrpc !== '2.0' || typeof message.method !== 'string' || (message.id !== undefined && message.id !== null && !['string', 'number'].includes(typeof message.id))) return rpcError(null, -32600, 'Invalid Request');
    const id = message.id, hasId = id !== undefined && id !== null;
    if (message.method === 'notifications/cancelled') {
        for (const entry of pending.values()) if (entry.rpcId === message.params?.requestId) finish(entry, Object.assign(new Error('MCP client cancelled this request before completion.'), {code: 'CANCELLED'}));
        return null;
    }
    if (!hasId) return null;
    if (message.method === 'initialize') return {jsonrpc: '2.0', id, result: {protocolVersion: PROTOCOL_VERSION, capabilities: {tools: {listChanged: false}, logging: {}}, serverInfo: {name: 'scratch-agent-mcp', version: VERSION}, instructions: 'Local-only editor operations. Enable each capability in the extension and approve mutations. (c) reserved vortex studios'}};
    if (['ping', 'logging/setLevel'].includes(message.method)) return {jsonrpc: '2.0', id, result: {}};
    if (message.method === 'tools/list') return {jsonrpc: '2.0', id, result: {tools: TOOLS.map(({action: _action, ...tool}) => tool)}};
    if (message.method !== 'tools/call') return rpcError(id, -32601, `Method not found: ${message.method}`);
    if (rpcPending.has(id)) return rpcError(id, -32600, 'Request ID is already in flight.');
    rpcPending.set(id, true);
    try {
        const result = await callTool(message.params?.name, message.params?.arguments ?? {}, id);
        return {jsonrpc: '2.0', id, result: {content: [{type: 'text', text: JSON.stringify(result)}]}};
    } catch (error) {
        return {jsonrpc: '2.0', id, result: {isError: true, content: [{type: 'text', text: JSON.stringify(structuredError(error))}]}};
    } finally { rpcPending.delete(id); }
}
let inputBuffer = '';
if (!standalone) {
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', chunk => {
        inputBuffer += chunk;
        if (Buffer.byteLength(inputBuffer) > MAX_BYTES) { inputBuffer = ''; process.stdout.write(`${JSON.stringify(rpcError(null, -32700, 'Input exceeds 8 MB.'))}\n`); return; }
        let newline;
        while ((newline = inputBuffer.indexOf('\n')) >= 0) {
            const line = inputBuffer.slice(0, newline).trim(); inputBuffer = inputBuffer.slice(newline + 1);
            if (!line) continue;
            let message;
            try { message = JSON.parse(line); } catch { process.stdout.write(`${JSON.stringify(rpcError(null, -32700, 'Parse error'))}\n`); continue; }
            void handleRpc(message).then(response => { if (response && !shuttingDown) process.stdout.write(`${JSON.stringify(response)}\n`); }).catch(error => log('error', 'RPC_FAILED', structuredError(error)));
        }
    });
    process.stdin.on('end', () => shutdown());
    process.stdin.on('error', () => shutdown(1));
}
function shutdown(code = 0) {
    if (shuttingDown) return;
    shuttingDown = true; process.exitCode = code;
    for (const entry of pending.values()) finish(entry, Object.assign(new Error('MCP client disconnected.'), {code: 'CLIENT_DISCONNECTED'}));
    if (pollWaiter) { clearTimeout(pollWaiter.timer); sendJson(pollWaiter.response, 503, {error: {code: 'SHUTDOWN', message: 'MCP client disconnected.'}}); pollWaiter = null; }
    bridge.close(); bridge.closeIdleConnections();
}
process.on('SIGINT', () => shutdown());
process.on('SIGTERM', () => shutdown());
setInterval(() => {
    if (lastExtensionPoll > 0 && !extensionConnected()) {
        editorState.editorConnected = false;
        for (const entry of pending.values()) finish(entry, Object.assign(new Error('Extension disconnected. Reconnect in Settings.'), {code: 'EXTENSION_DISCONNECTED'}));
    }
}, 5000).unref();
