import {BLOCK_CATALOG, MENU_FIELDS} from './shared/catalog.js';
import {capabilityForAction, physicsScript, fail} from './shared/core.js';
import {validateAction, toolForAction} from './shared/protocol.js';
import {DEFAULTS, sanitizeSettings} from './settings.js';
import {PollSupervisor, wait} from './supervisor.js';
import {runEditorCommand} from './editor.js';

const EDITORS = ['https://scratch.mit.edu/*', 'https://turbowarp.org/*'];
let health = {connectionState: 'disconnected', serverReachable: false, editorConnected: false, clientId: null, sessionId: null, lastContact: null, lastError: null, selectedEditor: null};
let editorTabId = null;
let activeCommand = null;
let watcher = null;
let approvals = new Map();
let commandCache = new Map();
let vmTail = Promise.resolve();
const uncertainTabs = new Set();
const startup = (async () => {
    await chrome.storage.local.setAccessLevel?.({accessLevel: 'TRUSTED_CONTEXTS'});
    const state = await chrome.storage.session.get(['commandCache']);
    commandCache = new Map(state.commandCache || []);
})().catch(error => { health.lastError = {code: 'STORAGE_ERROR', message: error.message}; });
async function getSettings() { return sanitizeSettings(await chrome.storage.local.get(null)); }
function toError(error) { return {code: error.code || 'OPERATION_FAILED', message: String(error.message || 'Check extension settings and retry.').replace(/Bearer\s+\S+|\b[a-f\d]{64}\b/gi, '[redacted]').slice(0, 600)}; }
async function request(settings, route, {method = 'GET', body, signal, timeout = 22000} = {}) {
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal?.addEventListener('abort', abort, {once: true});
    if (signal?.aborted) controller.abort();
    const timer = setTimeout(abort, timeout);
    try {
        const response = await fetch(`${settings.bridgeUrl}${route}`, {method, headers: {Authorization: `Bearer ${settings.bridgeToken}`, ...(body ? {'Content-Type': 'application/json'} : {})}, ...(body ? {body: JSON.stringify(body)} : {}), cache: 'no-store', signal: controller.signal});
        const result = await response.json();
        if (!response.ok) throw Object.assign(new Error(result.error?.message || `Local bridge returned HTTP ${response.status}.`), {code: result.error?.code || 'BRIDGE_HTTP_ERROR', status: response.status});
        return result;
    } catch (error) { if (controller.signal.aborted && !signal?.aborted) fail('BRIDGE_TIMEOUT', 'Local bridge timed out. Start your MCP client, check the port and retry.'); throw error; }
    finally { clearTimeout(timer); signal?.removeEventListener('abort', abort); }
}
export async function chooseEditorTab() {
    const tabs = await chrome.tabs.query({url: EDITORS});
    const candidates = tabs.filter(tab => {
        if (!Number.isInteger(tab.id) || !tab.url) return false;
        const url = new URL(tab.url);
        return url.hostname === 'scratch.mit.edu' ? /^\/(?:editor(?:\/|$)|projects\/(?:\d+\/)?editor(?:\/|$))/.test(url.pathname) : url.hostname === 'turbowarp.org' && (url.pathname === '/' || /^\/(?:\d+|editor)(?:\/|$)/.test(url.pathname));
    });
    const tab = candidates.find(t => t.active) || candidates.find(t => t.id === editorTabId) || candidates[0];
    if (!tab) fail('NO_EDITOR_TAB', 'Open a Scratch project editor or TurboWarp editor tab, then select Code/Scripts.');
    editorTabId = tab.id;
    return tab;
}
async function inject(tabId, action, payload) {
    const operation = vmTail.catch(() => {}).then(async () => {
        if (action === 'idle_snapshot' && activeCommand) return null;
        if (payload.commandExpiresAt && payload.commandExpiresAt <= Date.now()) fail('COMMAND_EXPIRED', 'Command expired before its VM execution slot became available.');
        if (uncertainTabs.has(tabId) && !['get_status', 'inspect_workspace', 'get_runtime_state', 'list_costumes', 'idle_snapshot'].includes(action)) fail('INDETERMINATE_RESULT', 'A previous VM operation timed out. Inspect the editor and reload its tab before making another edit.');
        let timer;
        try {
            const results = await Promise.race([
                chrome.scripting.executeScript({target: {tabId}, world: 'MAIN', func: runEditorCommand, args: [action, payload, BLOCK_CATALOG, MENU_FIELDS]}),
                new Promise((_, reject) => { timer = setTimeout(() => { uncertainTabs.add(tabId); reject(Object.assign(new Error('VM operation timed out. Its result is uncertain; it will not be replayed. Inspect and reload the editor.'), {code: 'INDETERMINATE_RESULT'})); }, Math.min(payload.executionTimeout || 25000, 120000)); })
            ]);
            const result = results?.[0]?.result;
            if (!result?.ok) throw Object.assign(new Error(result?.error?.message || 'Editor did not return a result. Reload the tab after updating the extension.'), {code: result?.error?.code || 'EDITOR_NO_RESULT'});
            return result.result;
        } finally { clearTimeout(timer); }
    });
    vmTail = operation;
    return operation;
}
async function detectEditor(generation, signal) {
    let lastError;
    for (const delay of [0, 500, 1000, 2000, 4000]) {
        await wait(delay, signal);
        if (!supervisor.current(generation)) fail('CANCELLED', 'Connection settings changed. Retry after reconnection.');
        try {
            const tab = await chooseEditorTab();
            const status = await inject(tab.id, 'get_status', {});
            if (!supervisor.current(generation)) fail('CANCELLED', 'Connection changed while detecting editor.');
            health.selectedEditor = {tabId: tab.id, title: status.editor, url: new URL(tab.url).origin};
            health.editorConnected = true;
            return {tab, status};
        } catch (error) {
            lastError = error;
            if (!['NO_EDITOR_TAB', 'EDITOR_LOADING', 'WORKSPACE_NOT_READY', 'EDITOR_NO_RESULT'].includes(error.code)) break;
        }
    }
    health.editorConnected = false;
    throw lastError;
}
async function persistCache() {
    for (const [key, value] of commandCache) if (value.expiresAt < Date.now()) commandCache.delete(key);
    while (commandCache.size > 128) commandCache.delete(commandCache.keys().next().value);
    while (commandCache.size > 1 && new TextEncoder().encode(JSON.stringify([...commandCache])).byteLength > 8 * 1024 * 1024) commandCache.delete(commandCache.keys().next().value);
    await chrome.storage.session.set({commandCache: [...commandCache]});
}
function stopWatcher() { if (watcher) { clearTimeout(watcher.timer); watcher = null; } }
async function startWatcher(payload, settings) {
    stopWatcher();
    if (!payload.enabled) return {watching: false};
    const state = {expires: Date.now() + (payload.durationSeconds || 300) * 1000, previous: null, generation: supervisor.generation};
    watcher = state;
    async function tick() {
        if (watcher !== state || Date.now() >= state.expires || !health.serverReachable || !supervisor.current(state.generation)) { if (watcher === state) stopWatcher(); return; }
        if (!activeCommand) {
            try {
                const currentSettings = await getSettings();
                if (!currentSettings.capabilities.idleWatcher || !currentSettings.capabilities.readWorkspace) { stopWatcher(); return; }
                const tab = await chooseEditorTab();
                const value = await inject(tab.id, 'idle_snapshot', {});
                if (!value) { if (watcher === state) state.timer = setTimeout(() => void tick(), payload.intervalMs || 5000); return; }
                if (state.previous && JSON.stringify(value) !== JSON.stringify(state.previous)) await request(settings, '/v1/events', {method: 'POST', body: {blockCount: value.blockCount, targetChanged: value.targetId !== state.previous.targetId, dataChanged: value.fingerprint !== state.previous.fingerprint}, timeout: 5000});
                state.previous = value;
            } catch (error) { health.lastError = toError(error); }
        }
        if (watcher === state) state.timer = setTimeout(() => void tick(), payload.intervalMs || 5000);
    }
    state.timer = setTimeout(() => void tick(), payload.intervalMs || 5000);
    return {watching: true, intervalMs: payload.intervalMs || 5000, expiresAt: state.expires};
}
async function executeCommand(command, settings, generation, signal) {
    if (!command || typeof command.id !== 'string' || command.id.length > 100 || !Number.isFinite(command.expiresAt) || command.expiresAt <= Date.now()) fail('COMMAND_EXPIRED', 'Command is malformed or expired; no edit was performed.');
    let payload = validateAction(command.action, command.payload || {}, settings);
    const capability = command.action === 'create_variable' && payload.type === 'list' ? 'createLists' : capabilityForAction(command.action);
    if (!settings.capabilities[capability]) fail('PERMISSION_DENIED', `Enable “${capability}” in extension Settings to use this tool.`);
    if (command.action === 'build_physics_script' && (!settings.capabilities.createVariables || !settings.capabilities.editScripts)) fail('PERMISSION_DENIED', 'Physics requires physics, create variables and build scripts permissions.');
    if (command.action === 'watch_idle' && !settings.capabilities.readWorkspace) fail('PERMISSION_DENIED', 'Idle watching also requires read workspace permission.');
    if (command.action === 'capture_diagnostic' && !settings.diagnosticCapture) fail('PERMISSION_DENIED', 'Enable local diagnostic capture in Privacy as well as the diagnostics capability.');
    const fingerprint = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify({action: command.action, payload})))), byte => byte.toString(16).padStart(2, '0')).join('');
    const key = command.id;
    const cached = commandCache.get(key);
    if (cached) {
        if (cached.fingerprint !== fingerprint) fail('IDEMPOTENCY_CONFLICT', 'Command ID was reused with different arguments.');
        if (cached.status === 'executing') fail('INDETERMINATE_RESULT', 'Worker restarted while this operation was executing. Inspect the editor before issuing a new operation; it will not be replayed.');
        if (cached.error) throw Object.assign(new Error(cached.error.message), {code: cached.error.code});
        return cached.result;
    }
    if (command.action === 'watch_idle' && !payload.enabled) return startWatcher(payload, settings);
    const {tab, status} = await detectEditor(generation, signal);
    const def = toolForAction(command.action);
    const mandatory = ['delete_blocks', 'delete_costume', 'reset_runtime', 'capture_diagnostic'].includes(command.action);
    const approvalKey = `${tab.id}:${status.targetId}:${command.action}`;
    const needsApproval = !def.annotations.readOnlyHint && (mandatory || settings.confirmEdits) && (mandatory || (approvals.get(approvalKey) || 0) <= Date.now());
    if (needsApproval) {
        const preview = JSON.stringify({...payload, ...(payload.dataUrl ? {dataUrl: '[local image data]'} : {})});
        const safePreview = preview.slice(0, 1500) + (preview.length > 1500 ? '\n[Preview truncated. Review the complete arguments in your MCP client.]' : '');
        const captureNotice = command.action === 'capture_diagnostic' ? settings.redactDiagnostics ? '\nStage will be fully masked; files stay local.' : '\nUNMASKED stage capture: project artwork may be visible. Files stay local.' : '';
        const response = await chrome.tabs.sendMessage(tab.id, {type: 'SCRATCH_AGENT_APPROVAL_REQUEST', requestId: command.id, expiresAt: Math.min(command.expiresAt, Date.now() + settings.requestTimeout), allowSession: !mandatory, sessionTTL: settings.sessionApprovalTTL, description: `${def.name} on ${status.currentTarget}${captureNotice}\n${safePreview}`});
        if (!response?.approved) fail('EDIT_DENIED', 'Operation denied or approval expired. No edit was performed.');
        if (response.session && !mandatory) approvals.set(approvalKey, Date.now() + settings.sessionApprovalTTL * 1000);
    }
    if (!supervisor.current(generation) || command.expiresAt <= Date.now()) fail('CANCELLED', 'Settings changed or command expired while waiting for approval.');
    const latest = await getSettings();
    if (JSON.stringify(latest) !== JSON.stringify(settings)) fail('SETTINGS_CHANGED', 'Settings changed during approval. Retry and review the operation again.');
    const alive = await request(settings, `/v1/commands/${encodeURIComponent(command.id)}`, {signal, timeout: 5000});
    if (!alive.active) fail('CANCELLED', 'The MCP client cancelled this operation or disconnected.');
    if (command.action === 'watch_idle') return startWatcher(payload, settings);
    if (command.action === 'build_physics_script') payload = {...payload, blocks: physicsScript(payload)};
    if (command.action === 'capture_diagnostic') payload.redact = settings.redactDiagnostics;
    commandCache.set(key, {status: 'executing', fingerprint, expiresAt: Date.now() + 300000});
    // Persist before mutation: a service-worker restart must never replay an uncertain edit.
    await persistCache();
    try {
        const result = await inject(tab.id, command.action, {...payload, expectedTargetId: status.targetId, mutationLimit: settings.maxBlocks, commandExpiresAt: command.expiresAt, executionTimeout: Math.min(settings.requestTimeout, Math.max(1000, command.expiresAt - Date.now()))});
        if (command.action === 'get_status') result.capabilities = settings.capabilities;
        commandCache.set(key, {status: 'done', fingerprint, result, expiresAt: Date.now() + 300000});
        await persistCache();
        health.connectionState = 'connected'; health.editorConnected = true; health.lastError = null;
        return result;
    } catch (error) {
        commandCache.set(key, {status: 'done', fingerprint, error: toError(error), expiresAt: Date.now() + 300000});
        await persistCache(); throw error;
    }
}
async function pollLoop(generation, signal) {
    await startup;
    let failures = 0;
    while (supervisor.current(generation)) {
        let settings;
        try {
            settings = await getSettings();
            if (!settings.bridgeToken) { health.connectionState = 'pairing'; health.serverReachable = false; stopWatcher(); return; }
            health.connectionState = failures ? 'degraded' : 'connecting';
            const ping = await request(settings, '/v1/ping', {signal, timeout: 5000});
            if (!supervisor.current(generation)) return;
            if (health.sessionId && health.sessionId !== ping.sessionId) { approvals.clear(); stopWatcher(); }
            Object.assign(health, {serverReachable: true, clientId: ping.clientId, sessionId: ping.sessionId, lastContact: Date.now()});
            if (settings.capabilities.readWorkspace && !health.editorConnected) {
                try { await detectEditor(generation, signal); health.lastError = null; }
                catch (error) { health.lastError = toError(error); }
            }
            health.connectionState = health.editorConnected ? 'connected' : 'degraded';
            await request(settings, '/v1/state', {method: 'POST', body: {editorConnected: health.editorConnected}, signal, timeout: 5000});
            const body = await request(settings, '/v1/next', {signal});
            if (!supervisor.current(generation)) return;
            failures = 0; health.lastContact = Date.now();
            if (body.command) {
                activeCommand = {id: body.command.id, action: body.command.action, expiresAt: body.command.expiresAt};
                let reply;
                try { reply = {id: body.command.id, result: await executeCommand(body.command, settings, generation, signal)}; }
                catch (error) { const detail = toError(error); reply = {id: body.command.id, error: detail}; health.lastError = detail; }
                finally { activeCommand = null; }
                try { await request(settings, '/v1/reply', {method: 'POST', body: reply, signal, timeout: 10000}); }
                catch (error) { if (error.status !== 410) throw error; }
            }
            await wait(settings.pollingInterval, signal);
        } catch (error) {
            if (!supervisor.current(generation)) return;
            failures++;
            health.serverReachable = false; health.editorConnected = false; health.connectionState = error.code === 'UNAUTHORIZED' ? 'error' : 'degraded'; health.lastError = toError(error);
            stopWatcher(); approvals.clear();
            await wait(Math.min(30000, 1000 * 2 ** Math.min(failures - 1, 5)), signal);
        }
    }
}
const supervisor = new PollSupervisor(pollLoop, error => { health.connectionState = 'error'; health.lastError = toError(error); });
async function uiStatus() {
    const settings = await getSettings();
    return {...health, paired: Boolean(settings.bridgeToken), capabilities: settings.capabilities, pending: activeCommand ? [activeCommand] : [], watching: Boolean(watcher)};
}
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    // Only trusted extension pages can change settings or run connection tests.
    // Full-tab options pages legitimately have sender.tab in current Chromium.
    // Trust the extension URL, never presence/absence of a tab object.
    if (sender.id !== chrome.runtime.id || !sender.url?.startsWith(chrome.runtime.getURL(''))) return false;
    const task = async () => {
        await startup;
        if (message?.type === 'SCRATCH_AGENT_GET_STATUS') return uiStatus();
        if (message?.type === 'SCRATCH_AGENT_TEST_CONNECTION') {
            const settings = sanitizeSettings(message.settings);
            if (!settings.bridgeToken) fail('PAIRING_REQUIRED', 'Paste your device-local pairing token first.');
            const result = await request(settings, '/v1/ping', {timeout: 5000});
            // Publish verified identity before saving triggers an asynchronous supervisor restart.
            Object.assign(health, {clientId: result.clientId, sessionId: result.sessionId, serverReachable: true, lastContact: Date.now(), connectionState: 'connecting', lastError: null});
            await chrome.storage.local.set(settings);
            return {ok: true, clientId: result.clientId};
        }
        if (message?.type === 'SCRATCH_AGENT_SAVE_SETTINGS') { const settings = sanitizeSettings(message.settings); await chrome.storage.local.set(settings); return {ok: true}; }
        if (message?.type === 'SCRATCH_AGENT_RESET') { await chrome.storage.local.clear(); await chrome.storage.local.set(DEFAULTS); return {ok: true}; }
        if (message?.type === 'SCRATCH_AGENT_RETRY') { supervisor.restart(); return {ok: true}; }
        fail('UNKNOWN_MESSAGE', 'Unsupported extension UI request.');
    };
    void task().then(sendResponse).catch(error => sendResponse({error: toError(error)}));
    return true;
});
chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && Object.keys(changes).some(k => Object.hasOwn(DEFAULTS, k))) { approvals.clear(); stopWatcher(); health.editorConnected = false; supervisor.restart(); } });
chrome.tabs.onRemoved.addListener(tabId => { uncertainTabs.delete(tabId); if (tabId === editorTabId) { editorTabId = null; health.editorConnected = false; approvals.clear(); stopWatcher(); } });
chrome.tabs.onUpdated.addListener((tabId, info) => { if (info.url || info.status === 'loading') uncertainTabs.delete(tabId); if (tabId === editorTabId && (info.url || info.status === 'loading')) { editorTabId = null; health.editorConnected = false; approvals.clear(); stopWatcher(); } });
chrome.runtime.onSuspend.addListener(() => { supervisor.stop(); stopWatcher(); });
chrome.alarms.onAlarm.addListener(alarm => { if (alarm.name === 'scratch-agent-keepalive' && !health.serverReachable) supervisor.restart(); });
void chrome.alarms.create('scratch-agent-keepalive', {periodInMinutes: 0.5});
chrome.runtime.onInstalled.addListener(() => supervisor.restart());
chrome.runtime.onStartup.addListener(() => supervisor.restart());
supervisor.restart();
