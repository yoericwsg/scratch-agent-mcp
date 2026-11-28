import {DEFAULTS} from './settings.js';
const $ = s => document.querySelector(s);
let clientId;
async function send(type) {
    if (!globalThis.chrome?.runtime?.sendMessage) throw new Error('Preview only. Load unpacked in Chrome/Edge to connect.');
    const response = await chrome.runtime.sendMessage({type});
    if (!response || response.error) throw new Error(response?.error?.message || 'Extension worker unavailable. Reload the extension.');
    return response;
}
async function render() {
    const status = await send('SCRATCH_AGENT_GET_STATUS');
    const stored = await chrome.storage.local.get(['theme']); document.documentElement.dataset.theme = stored.theme || 'system';
    const pill = $('#popup-status'); if (pill.dataset.state !== status.connectionState) globalThis.scratchSpring?.(pill, 4); pill.dataset.state = status.connectionState;
    $('#popup-status-label').textContent = status.connectionState === 'connected' ? 'Connected successfully' : status.lastError?.message || status.connectionState;
    $('#popup-editor-title').textContent = status.selectedEditor?.title || 'No ready editor'; $('#popup-editor-url').textContent = status.editorConnected ? 'Code workspace ready' : 'Select Code / Scripts in Scratch or TurboWarp';
    clientId = status.clientId; $('#client-id').textContent = clientId || 'Not paired'; $('#copy-client').disabled = !clientId;
    $('#popup-capabilities').textContent = `${Object.values(status.capabilities || {}).filter(Boolean).length} / ${Object.keys(DEFAULTS.capabilities).length}`;
    const queue = $('#pending-queue'); queue.replaceChildren();
    for (const operation of status.pending.length ? status.pending : [{action: 'No pending operations'}]) { const li = document.createElement('li'); li.textContent = operation.action.replaceAll('_', ' '); queue.append(li); }
    $('#watcher-state').textContent = status.watching ? 'Idle watcher active · bounded session' : 'Idle watcher off';
}
async function act(button, task) { button.disabled = true; $('#feedback').textContent = 'Working…'; try { $('#feedback').textContent = await task(); } catch (error) { $('#feedback').textContent = `${error.message} Retry when ready.`; } finally { button.disabled = false; } }
for (const selector of ['#open-settings', '#popup-connect']) $(selector).addEventListener('click', () => void act($(selector), async () => { if (!globalThis.chrome?.runtime?.openOptionsPage) throw new Error('Load the extension first.'); await chrome.runtime.openOptionsPage(); return 'Settings opened.'; }));
$('#copy-client').addEventListener('click', () => void act($('#copy-client'), async () => { if (!clientId) throw new Error('Pair first.'); await navigator.clipboard.writeText(clientId); return 'Client ID copied.'; }));
$('#retry').addEventListener('click', () => void act($('#retry'), async () => { await send('SCRATCH_AGENT_RETRY'); await render(); return 'Retry started; status updates automatically.'; }));
globalThis.scratchSpring?.($('.popup-shell'));
void render().catch(error => { $('#popup-status-label').textContent = error.message; });
setInterval(() => void render().catch(error => { $('#feedback').textContent = error.message; }), 2000);
