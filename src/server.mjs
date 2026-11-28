import {createServer} from 'node:http';
import {randomUUID, timingSafeEqual} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {capabilityForAction, normalizeScriptBlocks, validateVariableRequest} from './core.mjs';

const CONFIG_PATH = join(process.env.LOCALAPPDATA || join(homedir(), '.config'), 'ScratchAgentMCP', 'config.json');
const MAX_REQUEST_BYTES = 1024 * 1024;
const PAGE_TIMEOUT_MS = 25_000;
const __dirname = dirname(fileURLToPath(import.meta.url));
const standalone = process.argv.includes('--standalone');

let localConfig;
try {
    localConfig = JSON.parse(await readFile(CONFIG_PATH, 'utf8'));
} catch {
    console.error(`[scratch-agent-mcp] Pairing config not found. Run "node ${join(__dirname, '..', 'scripts', 'setup.mjs')}" first.`);
    process.exit(1);
}

const token = process.env.SCRATCH_MCP_TOKEN || localConfig.token;
const port = Number(process.env.SCRATCH_MCP_PORT || localConfig.port || 4317);
if (typeof token !== 'string' || token.length < 32 || !Number.isInteger(port) || port < 1024 || port > 65535) {
    console.error('[scratch-agent-mcp] Invalid pairing token or local bridge port. Run setup again.');
    process.exit(1);
}

const pending = new Map();
const commandQueue = [];
const waitingPolls = new Set();
let lastExtensionPoll = 0;

const tools = [
    {
        name: 'scratch_status',
        description: 'Check the connected Scratch/TurboWarp editor, selected target, project ID, and TurboWarp capabilities.',
        inputSchema: {type: 'object', properties: {}, additionalProperties: false},
        annotations: {readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false},
        action: 'get_status'
    },
    {
        name: 'scratch_inspect_workspace',
        description: 'Read sprites, variables, and blocks from the currently selected Scratch/TurboWarp workspace. Does not read account credentials or publish anything.',
        inputSchema: {
            type: 'object',
            properties: {maxBlocks: {type: 'integer', minimum: 1, maximum: 500, default: 120}},
            additionalProperties: false
        },
        annotations: {readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false},
        action: 'inspect_workspace'
    },
    {
        name: 'scratch_create_variable',
        description: 'Create a scalar variable or list in the currently selected Scratch/TurboWarp workspace.',
        inputSchema: {
            type: 'object',
            properties: {
                name: {type: 'string', minLength: 1, maxLength: 80},
                type: {type: 'string', enum: ['scalar', 'list'], default: 'scalar'}
            },
            required: ['name'],
            additionalProperties: false
        },
        annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false},
        action: 'create_variable'
    },
    {
        name: 'scratch_build_script',
        description: 'Add a Scratch script to the currently selected target. Start with event_whenflagclicked, then provide supported statement blocks in order. Variable blocks require an existing variable.',
        inputSchema: {
            type: 'object',
            properties: {
                blocks: {
                    type: 'array', minItems: 2, maxItems: 32,
                    items: {
                        type: 'object',
                        properties: {
                            opcode: {type: 'string'},
                            values: {type: 'object', additionalProperties: {type: ['string', 'number']}},
                            variableName: {type: 'string', maxLength: 80}
                        },
                        required: ['opcode'],
                        additionalProperties: false
                    }
                }
            },
            required: ['blocks'],
            additionalProperties: false
        },
        annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false},
        action: 'build_script'
    },
    {
        name: 'scratch_start_project',
        description: 'Start the currently open project by activating its green flag.',
        inputSchema: {type: 'object', properties: {}, additionalProperties: false},
        annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false},
        action: 'start_project'
    },
    {
        name: 'scratch_stop_project',
        description: 'Stop all running scripts in the currently open project.',
        inputSchema: {type: 'object', properties: {}, additionalProperties: false},
        annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false},
        action: 'stop_project'
    },
    {
        name: 'scratch_set_turbo_mode',
        description: 'Enable or disable the editor VM turbo mode. Supported by Scratch VM/TurboWarp; no project code is changed.',
        inputSchema: {
            type: 'object',
            properties: {enabled: {type: 'boolean'}},
            required: ['enabled'],
            additionalProperties: false
        },
        annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false},
        action: 'set_turbo_mode'
    }
];

function equalToken(candidate) {
    if (typeof candidate !== 'string') return false;
    const left = Buffer.from(token);
    const right = Buffer.from(candidate);
    return left.length === right.length && timingSafeEqual(left, right);
}

function setCors(request, response) {
    const origin = request.headers.origin;
    if (origin && !/^chrome-extension:\/\/[a-p]{32}$/.test(origin)) return false;
    if (origin) {
        response.setHeader('Access-Control-Allow-Origin', origin);
        response.setHeader('Vary', 'Origin');
    }
    response.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    response.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    response.setHeader('Access-Control-Max-Age', '600');
    return true;
}

function sendJson(response, status, value) {
    response.writeHead(status, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store'});
    response.end(JSON.stringify(value));
}

async function readJson(request) {
    const chunks = [];
    let size = 0;
    for await (const chunk of request) {
        size += chunk.length;
        if (size > MAX_REQUEST_BYTES) throw new Error('Request body is too large.');
        chunks.push(chunk);
    }
    if (size === 0) return {};
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function authorize(request) {
    const header = request.headers.authorization || '';
    return equalToken(header.startsWith('Bearer ') ? header.slice(7) : '');
}

function dispatchCommand(command) {
    const waiter = waitingPolls.values().next().value;
    if (waiter) {
        waitingPolls.delete(waiter);
        clearTimeout(waiter.timeout);
        waiter.response.off('close', waiter.onClose);
        sendJson(waiter.response, 200, {command});
        return;
    }
    commandQueue.push(command);
}

function enqueuePageCommand(action, payload = {}) {
    if (Date.now() - lastExtensionPoll > 45_000) {
        return Promise.reject(new Error('Chrome extension is not connected to the local MCP bridge. Open its Settings page and pair the token.'));
    }
    const id = randomUUID();
    const command = {id, action, payload};
    return new Promise((resolve, reject) => {
        const timeout = setTimeout(() => {
            pending.delete(id);
            reject(new Error('Scratch/TurboWarp did not reply in time. Make sure an editor tab is open and its Scripts/Code workspace has finished loading.'));
        }, PAGE_TIMEOUT_MS);
        pending.set(id, {resolve, reject, timeout});
        dispatchCommand(command);
    });
}

const bridge = createServer(async (request, response) => {
    if (!setCors(request, response)) return sendJson(response, 403, {error: 'Origin not allowed.'});
    if (request.method === 'OPTIONS') {
        response.writeHead(204);
        return response.end();
    }
    const url = new URL(request.url || '/', `http://127.0.0.1:${port}`);
    if (url.pathname === '/v1/ping' && request.method === 'GET') {
        if (!authorize(request)) return sendJson(response, 401, {error: 'Unauthorized.'});
        return sendJson(response, 200, {
            ok: true,
            service: 'scratch-agent-mcp',
            extensionConnected: Date.now() - lastExtensionPoll < 45_000
        });
    }
    if (!authorize(request)) return sendJson(response, 401, {error: 'Unauthorized.'});

    if (url.pathname === '/v1/next' && request.method === 'GET') {
        lastExtensionPoll = Date.now();
        if (commandQueue.length) return sendJson(response, 200, {command: commandQueue.shift()});
        const waiter = {response, timeout: null, onClose: null};
        waiter.onClose = () => waitingPolls.delete(waiter);
        waiter.timeout = setTimeout(() => {
            waitingPolls.delete(waiter);
            if (!response.writableEnded) sendJson(response, 200, {command: null});
        }, 20_000);
        waitingPolls.add(waiter);
        response.on('close', waiter.onClose);
        return;
    }

    if (url.pathname === '/v1/reply' && request.method === 'POST') {
        let body;
        try {
            body = await readJson(request);
        } catch (error) {
            return sendJson(response, 400, {error: error.message || 'Invalid JSON.'});
        }
        const entry = typeof body.id === 'string' ? pending.get(body.id) : null;
        if (!entry) return sendJson(response, 404, {error: 'No matching pending command.'});
        pending.delete(body.id);
        clearTimeout(entry.timeout);
        if (body.error) entry.reject(new Error(String(body.error).slice(0, 1000)));
        else entry.resolve(body.result);
        return sendJson(response, 200, {ok: true});
    }

    return sendJson(response, 404, {error: 'Not found.'});
});

bridge.on('clientError', (_error, socket) => socket.destroy());
bridge.listen(port, '127.0.0.1', () => {
    console.error(`[scratch-agent-mcp] Local extension bridge listening on http://127.0.0.1:${port}`);
    console.error('[scratch-agent-mcp] Waiting for MCP requests on stdio.');
});
bridge.on('error', error => {
    console.error(`[scratch-agent-mcp] Bridge error: ${error.message}`);
    process.exitCode = 1;
});

function toolResult(value) {
    return {content: [{type: 'text', text: JSON.stringify(value, null, 2)}]};
}

async function callTool(name, args = {}) {
    const tool = tools.find(item => item.name === name);
    if (!tool) throw new Error(`Unknown tool: ${name}`);
    let payload = args;
    if (name === 'scratch_build_script') payload = {blocks: normalizeScriptBlocks(args.blocks)};
    if (name === 'scratch_create_variable') payload = validateVariableRequest(args);
    if (name === 'scratch_inspect_workspace' && args.maxBlocks !== undefined && (!Number.isInteger(args.maxBlocks) || args.maxBlocks < 1 || args.maxBlocks > 500)) {
        throw new Error('maxBlocks must be an integer between 1 and 500.');
    }
    if (name === 'scratch_set_turbo_mode' && typeof args.enabled !== 'boolean') {
        throw new Error('enabled must be a boolean.');
    }
    return enqueuePageCommand(tool.action, payload);
}

function rpcError(id, code, message) {
    return {jsonrpc: '2.0', id, error: {code, message}};
}

async function handleRpc(message) {
    if (!message || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
        if (message?.id !== undefined) return rpcError(message.id, -32600, 'Invalid Request');
        return null;
    }
    const id = message.id;
    const hasId = id !== undefined && id !== null;
    try {
        if (message.method === 'initialize') {
            if (!hasId) return null;
            return {
                jsonrpc: '2.0', id,
                result: {
                    protocolVersion: '2025-03-26',
                    capabilities: {tools: {listChanged: false}},
                    serverInfo: {name: 'scratch-agent-mcp', version: '0.2.0'}
                }
            };
        }
        if (message.method === 'notifications/initialized' || message.method === 'notifications/cancelled') return null;
        if (message.method === 'ping') return hasId ? {jsonrpc: '2.0', id, result: {}} : null;
        if (message.method === 'tools/list') {
            if (!hasId) return null;
            return {jsonrpc: '2.0', id, result: {tools: tools.map(({name, description, inputSchema, annotations}) => ({name, description, inputSchema, annotations}))}};
        }
        if (message.method === 'tools/call') {
            if (!hasId) return null;
            try {
                const result = await callTool(message.params?.name, message.params?.arguments || {});
                return {jsonrpc: '2.0', id, result: toolResult(result)};
            } catch (error) {
                return {jsonrpc: '2.0', id, result: {content: [{type: 'text', text: error.message || 'Tool failed.'}], isError: true}};
            }
        }
        if (!hasId) return null;
        return rpcError(id, -32601, `Method not found: ${message.method}`);
    } catch (error) {
        return hasId ? rpcError(id, -32603, error.message || 'Internal error') : null;
    }
}

let inputBuffer = '';
process.stdin.setEncoding('utf8');
if (!standalone) {
    process.stdin.on('data', chunk => {
        inputBuffer += chunk;
        if (inputBuffer.length > MAX_REQUEST_BYTES * 2) {
            console.error('[scratch-agent-mcp] Dropping oversized stdio input buffer.');
            inputBuffer = '';
            return;
        }
        let newline;
        while ((newline = inputBuffer.indexOf('\n')) >= 0) {
            const line = inputBuffer.slice(0, newline).trim();
            inputBuffer = inputBuffer.slice(newline + 1);
            if (!line) continue;
            void (async () => {
                let message;
                try {
                    message = JSON.parse(line);
                } catch {
                    process.stdout.write(`${JSON.stringify(rpcError(null, -32700, 'Parse error'))}\n`);
                    return;
                }
                const response = await handleRpc(message);
                if (response) process.stdout.write(`${JSON.stringify(response)}\n`);
            })().catch(error => console.error(`[scratch-agent-mcp] RPC handling error: ${error.message}`));
        }
    });

    process.stdin.on('end', () => {
        for (const entry of pending.values()) {
            clearTimeout(entry.timeout);
            entry.reject(new Error('MCP client disconnected.'));
        }
        pending.clear();
        for (const waiter of waitingPolls) {
            clearTimeout(waiter.timeout);
            if (!waiter.response.writableEnded) sendJson(waiter.response, 503, {error: 'MCP server is shutting down.'});
        }
        waitingPolls.clear();
        bridge.close();
    });
}
