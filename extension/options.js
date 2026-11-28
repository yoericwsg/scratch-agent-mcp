import {CAPABILITIES, DEFAULTS, sanitizeSettings} from './settings.js';
const $ = selector => document.querySelector(selector);
const inExtension = Boolean(globalThis.chrome?.storage?.local);
let settings = {...DEFAULTS};
let clientId = '';
let statusGeneration = 0;
for (const [key, label] of Object.entries(CAPABILITIES)) {
    const row = document.createElement('label'); row.className = 'permission-row';
    const copy = document.createElement('span'); copy.className = 'permission-copy'; const strong = document.createElement('strong'); strong.textContent = label; copy.append(strong);
    const badge = document.createElement('span'); badge.className = 'permission-badge'; badge.textContent = key === 'readWorkspace' ? 'READ ONLY' : 'OPT IN';
    const input = document.createElement('input'); input.type = 'checkbox'; input.className = 'switch-input'; input.dataset.capability = key;
    const indicator = document.createElement('span'); indicator.className = 'switch'; indicator.setAttribute('aria-hidden', 'true');
    row.append(copy, badge, input, indicator);
    (['readWorkspace', 'createVariables', 'createLists', 'editScripts'].includes(key) ? $('#capability-list') : $('#extra-capability-list')).append(row);
    input.addEventListener('change', countPermissions);
}
function feedback(selector, message, state = 'idle') { const node = $(selector); node.textContent = message; node.dataset.state = state; }
function toast(message) { const element = $('#toast'); element.textContent = message; element.hidden = false; globalThis.scratchSpring?.(element); clearTimeout(toast.timer); toast.timer = setTimeout(() => { element.hidden = true; }, 3500); }
async function send(message) {
    if (!inExtension) throw new Error('Preview only. Load the unpacked extension in Chrome/Edge to use this action.');
    const result = await chrome.runtime.sendMessage(message);
    if (!result || result.error) throw new Error(result?.error?.message || 'Extension worker did not reply. Reload the extension and retry.');
    return result;
}
function countPermissions() { $('#permission-count').textContent = `${[...document.querySelectorAll('[data-capability]')].filter(x => x.checked).length} ENABLED`; }
function renderSettings() {
    $('#bridge-url').value = settings.bridgeUrl; $('#pair-token').value = settings.bridgeToken;
    for (const input of document.querySelectorAll('[data-capability]')) input.checked = settings.capabilities[input.dataset.capability];
    for (const key of Object.keys(DEFAULTS)) { const node = document.getElementById(key); if (node) { if (node.type === 'checkbox') node.checked = settings[key]; else node.value = settings[key]; } }
    document.documentElement.dataset.theme = settings.theme; countPermissions();
}
function collect() {
    const result = {...settings, settingsVersion: 110, bridgeUrl: $('#bridge-url').value.trim(), bridgeToken: $('#pair-token').value.trim(), capabilities: Object.fromEntries([...document.querySelectorAll('[data-capability]')].map(n => [n.dataset.capability, n.checked]))};
    for (const key of Object.keys(DEFAULTS)) { const node = document.getElementById(key); if (node) result[key] = node.type === 'checkbox' ? node.checked : node.type === 'number' ? Number(node.value) : node.value; }
    result.confirmDeletes = true;
    return sanitizeSettings(result);
}
async function refresh() {
    const generation = ++statusGeneration;
    if (!inExtension) { feedback('#connection-label', 'Preview · not connected'); return; }
    const status = await send({type: 'SCRATCH_AGENT_GET_STATUS'});
    if (generation !== statusGeneration) return;
    const pill = $('#connection-status'), prior = pill.dataset.state; pill.dataset.state = status.connectionState;
    if (prior !== status.connectionState) globalThis.scratchSpring?.(pill, 4);
    feedback('#connection-label', status.connectionState === 'connected' ? 'Connected successfully' : status.connectionState);
    feedback('#editor-title', status.selectedEditor?.title || 'No ready editor');
    feedback('#editor-meta', status.lastError?.message || (status.editorConnected ? 'Code workspace ready' : 'Select Code / Scripts in your editor.'));
    clientId = status.clientId || ''; feedback('#client-id', clientId || 'Not paired'); $('#copy-client').disabled = !clientId;
    feedback('#last-seen', status.lastContact ? `Last seen ${new Date(status.lastContact).toLocaleTimeString()}` : 'No contact yet');
    if (settings.debugLogs) $('#last-seen').textContent += ` · ${status.lastError?.code || 'OK'} · session ${status.sessionId || 'none'}`;
}
async function action(button, selector, task) {
    button.disabled = true; feedback(selector, 'Working…', 'loading');
    try { const message = await task(); feedback(selector, message, 'success'); toast(message); }
    catch (error) { feedback(selector, `${error.message} Use the same button to retry.`, 'error'); }
    finally { button.disabled = false; }
}
$('#pair-form').addEventListener('submit', event => {
    event.preventDefault();
    void action($('#connect-button'), '#pair-feedback', async () => {
        // Pairing never silently enables staged capability changes.
        const candidate = sanitizeSettings({...settings, bridgeUrl: $('#bridge-url').value.trim(), bridgeToken: $('#pair-token').value.trim()});
        const result = await send({type: 'SCRATCH_AGENT_TEST_CONNECTION', settings: candidate}); settings = candidate;
        clientId = result.clientId; feedback('#client-id', clientId); await refresh(); return `Paired successfully · ${result.clientId}`;
    });
});
$('#settings-form').addEventListener('submit', event => { event.preventDefault(); void action($('#save-settings'), '#permission-feedback', async () => { const candidate = collect(); await send({type: 'SCRATCH_AGENT_SAVE_SETTINGS', settings: candidate}); settings = candidate; document.documentElement.dataset.theme = settings.theme; return 'Permissions and limits saved on this device.'; }); });
$('#theme').addEventListener('change', async () => {
    const theme = $('#theme').value; document.documentElement.dataset.theme = theme;
    if (!inExtension) { feedback('#permission-feedback', 'Theme previewed. Load the extension to keep this preference.'); return; }
    try { const candidate = {...settings, theme}; await send({type: 'SCRATCH_AGENT_SAVE_SETTINGS', settings: candidate}); settings = candidate; toast('Theme saved.'); }
    catch (error) { feedback('#permission-feedback', `${error.message} Choose the theme again to retry.`, 'error'); }
});
$('#toggle-token').addEventListener('click', () => { const show = $('#pair-token').type === 'password'; $('#pair-token').type = show ? 'text' : 'password'; $('#toggle-token').setAttribute('aria-label', show ? 'Hide token' : 'Show token'); });
$('#disconnect-button').addEventListener('click', () => void action($('#disconnect-button'), '#pair-feedback', async () => { const candidate = {...settings, bridgeToken: ''}; await send({type: 'SCRATCH_AGENT_SAVE_SETTINGS', settings: candidate}); settings = candidate; $('#pair-token').value = ''; await refresh(); return 'Token forgotten in this browser.'; }));
$('#refresh-status').addEventListener('click', () => void action($('#refresh-status'), '#pair-feedback', async () => { await send({type: 'SCRATCH_AGENT_RETRY'}); await refresh(); return 'Connection retry started. Status updates automatically.'; }));
$('#reset-settings').addEventListener('click', () => { if (confirm('Forget pairing and reset all permissions and limits?')) void action($('#reset-settings'), '#permission-feedback', async () => { await send({type: 'SCRATCH_AGENT_RESET'}); settings = {...DEFAULTS}; renderSettings(); await refresh(); return 'Settings reset. All mutation permissions are off.'; }); });
$('#copy-client').addEventListener('click', () => void action($('#copy-client'), '#pair-feedback', async () => { if (!clientId) throw new Error('Pair first.'); await navigator.clipboard.writeText(clientId); return 'Client ID copied.'; }));
try { if (inExtension) settings = sanitizeSettings(await chrome.storage.local.get(null)); else feedback('#pair-feedback', 'Visual preview only. Connection and storage require the unpacked extension.'); renderSettings(); await refresh(); }
catch (error) { feedback('#pair-feedback', error.message, 'error'); }
setInterval(() => { if (!document.hidden) void refresh().catch(error => feedback('#pair-feedback', error.message, 'error')); }, 3000);
