async function render() {
    const status = await chrome.runtime.sendMessage({type: 'SCRATCH_AGENT_GET_STATUS'});
    if (!status) return;
    const pill = document.querySelector('#popup-status');
    const label = document.querySelector('#popup-status-label');
    if (!status.paired) {
        pill.dataset.state = 'offline';
        label.textContent = 'Pair this extension in Settings';
    } else if (status.serverReachable) {
        pill.dataset.state = 'online';
        label.textContent = 'Local bridge connected';
    } else {
        pill.dataset.state = 'error';
        label.textContent = status.lastError || 'Local bridge not reachable';
    }
    document.querySelector('#popup-editor-title').textContent = status.editor?.title || 'No editor tab found';
    document.querySelector('#popup-editor-url').textContent = status.editor?.url || 'Open a Scratch or TurboWarp project';
    const enabled = Object.values(status.capabilities || {}).filter(Boolean).length;
    document.querySelector('#popup-capabilities').textContent = `${enabled} / 5 enabled`;
}

function openSettings() {
    void chrome.runtime.openOptionsPage();
}

document.querySelector('#open-settings').addEventListener('click', openSettings);
document.querySelector('#popup-connect').addEventListener('click', openSettings);
void render();
