const DEFAULTS = {
    bridgeToken: '',
    capabilities: {
        readWorkspace: true,
        createVariables: true,
        editScripts: false,
        controlPlayback: false,
        turboMode: false
    },
    confirmEdits: true
};

const form = document.querySelector('#pair-form');
const tokenInput = document.querySelector('#pair-token');
const feedback = document.querySelector('#pair-feedback');
const statusPill = document.querySelector('#connection-status');
const statusLabel = document.querySelector('#connection-label');
const editorTitle = document.querySelector('#editor-title');
const editorMeta = document.querySelector('#editor-meta');
const permissionFeedback = document.querySelector('#permission-feedback');
const CAPABILITY_KEYS = ['readWorkspace', 'createVariables', 'editScripts', 'controlPlayback', 'turboMode'];
const inExtension = Boolean(globalThis.chrome?.storage?.local);

function setFeedback(message, state = '') {
    feedback.textContent = message;
    feedback.dataset.state = state;
}

async function loadSettings() {
    if (!inExtension) {
        for (const input of document.querySelectorAll('[data-capability]')) {
            input.checked = Boolean(DEFAULTS.capabilities[input.dataset.capability]);
        }
        document.querySelector('#confirm-edits').checked = DEFAULTS.confirmEdits;
        tokenInput.placeholder = 'Load this page as the extension to pair';
        editorTitle.textContent = 'Extension preview';
        editorMeta.textContent = 'Connection status appears in Chrome';
        setConnectionState('offline', 'Preview only');
        setFeedback('Preview mode — load the extension to save a pairing token.');
        updatePermissionCount();
        return;
    }
    const stored = await chrome.storage.local.get(DEFAULTS);
    tokenInput.value = stored.bridgeToken;
    for (const input of document.querySelectorAll('[data-capability]')) {
        input.checked = Boolean(stored.capabilities?.[input.dataset.capability]);
    }
    document.querySelector('#confirm-edits').checked = Boolean(stored.confirmEdits);
    updatePermissionCount();
    await refreshStatus();
}

async function refreshStatus() {
    if (!inExtension) return;
    const [status] = await Promise.all([
        chrome.runtime.sendMessage({type: 'SCRATCH_AGENT_GET_STATUS'}),
        new Promise(resolve => setTimeout(resolve, 100))
    ]);
    if (!status) return;
    if (status.editor) {
        editorTitle.textContent = status.editor.title;
        editorMeta.textContent = status.editor.url;
    } else {
        editorTitle.textContent = 'No editor tab found';
        editorMeta.textContent = 'Open a Scratch or TurboWarp project to connect';
    }

    if (status.paired && status.serverReachable) {
        setConnectionState('online', status.editor ? `Connected · ${status.editor.active ? 'active editor tab' : 'editor tab ready'}` : 'Bridge connected · no editor tab');
    } else if (status.paired) {
        setConnectionState('error', status.lastError || 'MCP server is offline');
    } else {
        setConnectionState('offline', 'Not paired');
    }
}

function setConnectionState(state, label) {
    statusPill.dataset.state = state;
    statusLabel.textContent = label;
}

async function pingBridge(candidate) {
    const response = await fetch('http://127.0.0.1:4317/v1/ping', {
        headers: {Authorization: `Bearer ${candidate}`},
        cache: 'no-store'
    });
    if (!response.ok) throw new Error(response.status === 401 ? 'That token was not accepted. Run node ./scripts/setup.mjs and paste its token.' : `Local bridge returned HTTP ${response.status}. Connect your MCP client or start a standalone server process.`);
    return response.json();
}

form.addEventListener('submit', async event => {
    event.preventDefault();
    const candidate = tokenInput.value.trim();
    if (candidate.length < 32) {
        setFeedback('Pairing tokens must be at least 32 characters.', 'error');
        tokenInput.focus();
        return;
    }
    const button = document.querySelector('#connect-button');
    button.disabled = true;
    button.textContent = 'Testing local bridge…';
    setFeedback('Checking 127.0.0.1:4317…');
    try {
        await pingBridge(candidate);
        await chrome.storage.local.set({bridgeToken: candidate});
        setFeedback('Connected. Your local bridge accepted the pairing token.');
        await refreshStatus();
    } catch (error) {
        setFeedback(error.message || 'Could not reach the local bridge.', 'error');
    } finally {
        button.disabled = false;
        button.innerHTML = '<span class="button-spark" aria-hidden="true">✳</span> Save &amp; connect';
    }
});

document.querySelector('#toggle-token').addEventListener('click', event => {
    const reveal = tokenInput.type === 'password';
    tokenInput.type = reveal ? 'text' : 'password';
    event.currentTarget.setAttribute('aria-label', reveal ? 'Hide token' : 'Show token');
});

document.querySelector('#disconnect-button').addEventListener('click', async () => {
    if (!inExtension) {
        setFeedback('Preview only — load the extension to change pairing settings.');
        return;
    }
    await chrome.storage.local.set({bridgeToken: ''});
    tokenInput.value = '';
    setFeedback('Pairing token removed from this browser.');
    await refreshStatus();
});

document.querySelector('#refresh-status').addEventListener('click', refreshStatus);

function updatePermissionCount() {
    const enabled = [...document.querySelectorAll('[data-capability]')].filter(input => input.checked).length;
    document.querySelector('#permission-count').textContent = `${enabled} ENABLED`;
}

async function saveCapabilities() {
    const capabilities = Object.fromEntries(CAPABILITY_KEYS.map(key => [
        key,
        Boolean(document.querySelector(`[data-capability="${key}"]`).checked)
    ]));
    const confirmEdits = document.querySelector('#confirm-edits').checked;
    if (inExtension) await chrome.storage.local.set({capabilities, confirmEdits});
    updatePermissionCount();
    permissionFeedback.textContent = inExtension ? 'Permissions saved on this device.' : 'Preview only — changes are not saved.';
}

for (const input of document.querySelectorAll('[data-capability]')) input.addEventListener('change', saveCapabilities);
document.querySelector('#confirm-edits').addEventListener('change', saveCapabilities);

void loadSettings().catch(error => setFeedback(`Could not load extension settings: ${error.message}`, 'error'));
setInterval(() => void refreshStatus(), 5000);
