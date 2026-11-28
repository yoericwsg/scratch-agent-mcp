const BRIDGE_URL = 'http://127.0.0.1:4317';
const EDITOR_PATTERNS = ['https://scratch.mit.edu/*', 'https://turbowarp.org/*'];

let pollingGeneration = 0;
let polling = false;
let health = {
    serverReachable: false,
    lastContact: null,
    lastError: 'Pair the extension with your local MCP server.',
    selectedEditor: null
};

const ACTION_CAPABILITY = {
    get_status: 'readWorkspace',
    inspect_workspace: 'readWorkspace',
    create_variable: 'createVariables',
    build_script: 'editScripts',
    start_project: 'controlPlayback',
    stop_project: 'controlPlayback',
    set_turbo_mode: 'turboMode'
};

async function getSettings() {
    const stored = await chrome.storage.local.get({
        bridgeToken: '',
        capabilities: {
            readWorkspace: true,
            createVariables: true,
            editScripts: false,
            controlPlayback: false,
            turboMode: false
        },
        confirmEdits: true
    });
    return stored;
}

function wait(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

async function sendReply(id, result, error) {
    const settings = await getSettings();
    if (!settings.bridgeToken) return;
    try {
        await fetch(`${BRIDGE_URL}/v1/reply`, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${settings.bridgeToken}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({id, ...(error ? {error} : {result})})
        });
    } catch (requestError) {
        health.lastError = `Could not return the tool result: ${requestError.message}`;
    }
}

async function chooseEditorTab() {
    const tabs = await chrome.tabs.query({url: EDITOR_PATTERNS});
    const editorTabs = tabs.filter(tab => {
        if (!tab.url) return false;
        try {
            const url = new URL(tab.url);
            if (url.hostname === 'scratch.mit.edu') {
                return /^\/editor(?:\/|$)/.test(url.pathname) || /^\/projects\/(?:\d+\/)?editor(?:\/|$)/.test(url.pathname);
            }
            if (url.hostname === 'turbowarp.org') {
                return url.pathname === '/' || /^\/(?:\d+|editor)(?:\/|$)/.test(url.pathname);
            }
        } catch {
            return false;
        }
        return false;
    });
    const active = editorTabs.find(tab => tab.active && Number.isInteger(tab.id));
    const tab = active || editorTabs.find(item => Number.isInteger(item.id));
    if (!tab) throw new Error('Open a Scratch project editor or TurboWarp editor tab first.');
    return tab;
}

async function executeCommand(command) {
    const settings = await getSettings();
    const capability = ACTION_CAPABILITY[command.action];
    if (!capability) throw new Error(`The extension does not recognize the requested action: ${command.action}.`);
    if (!settings.capabilities?.[capability]) {
        throw new Error(`Permission is off in Scratch Agent Link settings: ${capability}.`);
    }

    const tab = await chooseEditorTab();
    health.selectedEditor = {tabId: tab.id, title: tab.title || 'Scratch editor', url: tab.url};
    if (settings.confirmEdits && ['create_variable', 'build_script'].includes(command.action)) {
        const noun = command.action === 'build_script' ? 'script' : (command.payload.type === 'list' ? 'list' : 'variable');
        const describeBlock = block => {
            const labels = {
                event_whenflagclicked: 'When green flag clicked',
                motion_movesteps: `Move ${block.values?.STEPS ?? 10} steps`,
                motion_turnright: `Turn right ${block.values?.DEGREES ?? 15}°`,
                motion_turnleft: `Turn left ${block.values?.DEGREES ?? 15}°`,
                motion_gotoxy: `Go to x:${block.values?.X ?? 0} y:${block.values?.Y ?? 0}`,
                motion_setx: `Set x to ${block.values?.X ?? 0}`,
                motion_sety: `Set y to ${block.values?.Y ?? 0}`,
                motion_changexby: `Change x by ${block.values?.DX ?? 10}`,
                motion_changeyby: `Change y by ${block.values?.DY ?? 10}`,
                motion_pointindirection: `Point in direction ${block.values?.DIRECTION ?? 90}°`,
                looks_say: `Say “${String(block.values?.MESSAGE ?? '').slice(0, 36)}”`,
                looks_sayforsecs: `Say “${String(block.values?.MESSAGE ?? '').slice(0, 30)}” for ${block.values?.SECS ?? 2}s`,
                looks_think: `Think “${String(block.values?.MESSAGE ?? '').slice(0, 36)}”`,
                control_wait: `Wait ${block.values?.DURATION ?? 1}s`,
                looks_show: 'Show sprite',
                looks_hide: 'Hide sprite',
                data_setvariableto: `Set ${block.variableName} to ${block.values?.VALUE ?? 0}`,
                data_changevariableby: `Change ${block.variableName} by ${block.values?.VALUE ?? 1}`
            };
            return labels[block.opcode] || block.opcode;
        };
        const scriptPreview = (command.payload.blocks || []).slice(0, 5).map(describeBlock).join('  →  ');
        const remaining = Math.max(0, (command.payload.blocks?.length || 0) - 5);
        const description = command.action === 'build_script'
            ? `Add to the selected target: ${scriptPreview}${remaining ? `  →  +${remaining} more` : ''}?`
            : `Create ${noun} “${command.payload.name}” in the currently selected workspace?`;
        const approval = await chrome.tabs.sendMessage(tab.id, {
            type: 'SCRATCH_AGENT_APPROVAL_REQUEST',
            description
        });
        if (!approval?.approved) throw new Error('Edit denied in the Scratch Agent Link approval panel.');
    }

    const executions = await chrome.scripting.executeScript({
        target: {tabId: tab.id},
        world: 'MAIN',
        func: runEditorCommand,
        args: [command.action, command.payload || {}]
    });
    return executions?.[0]?.result ?? null;
}

// Chrome serializes this self-contained function into the selected tab's MAIN world.
// Unlike a postMessage command listener, the page cannot invoke it to bypass extension permissions.
async function runEditorCommand(action, payload) {
    const catalog = {
        event_whenflagclicked: {kind: 'hat', values: {}},
        motion_movesteps: {kind: 'statement', values: {STEPS: 'number'}},
        motion_turnright: {kind: 'statement', values: {DEGREES: 'number'}},
        motion_turnleft: {kind: 'statement', values: {DEGREES: 'number'}},
        motion_gotoxy: {kind: 'statement', values: {X: 'number', Y: 'number'}},
        motion_setx: {kind: 'statement', values: {X: 'number'}},
        motion_sety: {kind: 'statement', values: {Y: 'number'}},
        motion_changexby: {kind: 'statement', values: {DX: 'number'}},
        motion_changeyby: {kind: 'statement', values: {DY: 'number'}},
        motion_pointindirection: {kind: 'statement', values: {DIRECTION: 'number'}},
        looks_say: {kind: 'statement', values: {MESSAGE: 'text'}},
        looks_sayforsecs: {kind: 'statement', values: {MESSAGE: 'text', SECS: 'number'}},
        looks_think: {kind: 'statement', values: {MESSAGE: 'text'}},
        control_wait: {kind: 'statement', values: {DURATION: 'number'}},
        looks_show: {kind: 'statement', values: {}},
        looks_hide: {kind: 'statement', values: {}},
        data_setvariableto: {kind: 'statement', values: {VALUE: 'number'}, variable: true},
        data_changevariableby: {kind: 'statement', values: {VALUE: 'number'}, variable: true}
    };

    function isVm(value) {
        return Boolean(value && value.runtime && typeof value.toJSON === 'function');
    }

    function inspectFiberForVm(start) {
        let fiber = start;
        let depth = 0;
        while (fiber && depth++ < 100) {
            const props = fiber.memoizedProps || fiber.pendingProps;
            if (isVm(props?.vm)) return props.vm;
            if (isVm(fiber.stateNode?.props?.vm)) return fiber.stateNode.props.vm;
            fiber = fiber.return;
        }
        return null;
    }

    function findVm() {
        const direct = [window.vm, window.Scratch?.vm, window.scratch?.vm].find(isVm);
        if (direct) return direct;
        const anchors = [document.querySelector('#blocks'), document.querySelector('.blocklySvg'), ...document.querySelectorAll('[class*="blocklyBlockCanvas"]')].filter(Boolean);
        for (const element of anchors) {
            for (const key of Object.keys(element)) {
                if (key.startsWith('__reactFiber$')) {
                    const vm = inspectFiberForVm(element[key]);
                    if (vm) return vm;
                }
            }
        }
        const nodes = document.querySelectorAll('body *');
        for (let index = 0; index < Math.min(nodes.length, 1400); index++) {
            for (const key of Object.keys(nodes[index])) {
                if (key.startsWith('__reactFiber$')) {
                    const vm = inspectFiberForVm(nodes[index][key]);
                    if (vm) return vm;
                }
            }
        }
        return null;
    }

    function findWorkspace() {
        for (const library of [window.ScratchBlocks, window.Blockly].filter(Boolean)) {
            try {
                const workspace = library.getMainWorkspace?.() || library.mainWorkspace;
                if (workspace && !workspace.isFlyout && !workspace.isDisposed?.()) return {library, workspace};
            } catch {
                // The editor can be midway through mounting.
            }
        }
        throw new Error('The block workspace is not ready. Open the Scripts/Code tab and wait for the blocks to load.');
    }

    function currentTargetName(vm) {
        const fromVm = vm?.editingTarget?.getName?.();
        if (fromVm) return fromVm;
        const selected = document.querySelector('[class*="sprite-selector-item_is-selected"], [aria-pressed="true"][class*="sprite"]');
        return selected?.getAttribute('aria-label')?.trim() || selected?.querySelector('[class*="name"]')?.textContent?.trim() || 'Current target';
    }

    function projectIdFromLocation() {
        const scratchId = location.pathname.match(/\/projects\/(\d+)/)?.[1];
        if (scratchId) return scratchId;
        const queryId = new URL(location.href).searchParams.get('project');
        if (queryId) return queryId;
        return location.hostname === 'turbowarp.org' ? location.pathname.match(/^\/(\d+)(?:\/|$)/)?.[1] || null : null;
    }

    function getStatus() {
        const {workspace} = findWorkspace();
        const vm = findVm();
        const projectId = projectIdFromLocation();
        const targets = vm?.runtime?.targets || [];
        const sprites = [...new Set(targets.filter(target => !target.isStage && target.isOriginal !== false).map(target => target.getName?.() || target.sprite?.name).filter(Boolean))];
        return {
            connected: true,
            editor: location.hostname === 'turbowarp.org' ? 'TurboWarp' : 'Scratch',
            pageTitle: document.title,
            projectId,
            currentTarget: currentTargetName(vm),
            sprites,
            blockCount: workspace.getAllBlocks(false).length,
            turboMode: typeof vm?.setTurboMode === 'function' ? Boolean(vm.runtime?.turboMode) : null,
            playbackControl: typeof vm?.greenFlag === 'function' && typeof vm?.stopAll === 'function',
            turboControl: typeof vm?.setTurboMode === 'function'
        };
    }

    function inspectWorkspace() {
        const {workspace} = findWorkspace();
        const vm = findVm();
        const maxBlocks = Math.max(1, Math.min(500, Number(payload.maxBlocks) || 120));
        const allBlocks = workspace.getAllBlocks(false);
        const blocks = allBlocks.slice(0, maxBlocks).map(block => {
            const fields = {};
            for (const input of block.inputList || []) {
                for (const field of input.fieldRow || []) {
                    if (!field.name || field.name.startsWith('_')) continue;
                    try {
                        const value = block.getFieldValue(field.name);
                        if (value !== null && value !== undefined) fields[field.name] = value;
                    } catch {
                        // Ignore custom fields that cannot be safely read.
                    }
                }
            }
            return {id: block.id, opcode: block.type, parentId: block.getParent?.()?.id || null, topLevel: !block.getParent?.(), shadow: Boolean(block.isShadow?.()), fields};
        });
        return {
            editor: location.hostname === 'turbowarp.org' ? 'TurboWarp' : 'Scratch',
            projectId: projectIdFromLocation(),
            currentTarget: currentTargetName(vm),
            sprites: [...new Set((vm?.runtime?.targets || []).filter(target => !target.isStage && target.isOriginal !== false).map(target => target.getName?.() || target.sprite?.name).filter(Boolean))],
            variables: workspace.getAllVariables().map(variable => ({id: variable.getId?.() || variable.id, name: variable.name, type: variable.type || 'scalar'})),
            blocks,
            total: allBlocks.length,
            truncated: allBlocks.length > maxBlocks
        };
    }

    function createVariable() {
        const {workspace} = findWorkspace();
        const name = String(payload.name || '').trim();
        if (!name || name.length > 80) throw new Error('Variable name must be 1–80 characters.');
        const type = payload.type === 'list' ? 'list' : '';
        const existing = workspace.getAllVariables().find(variable => variable.name === name && (variable.type || '') === type);
        if (existing) return {created: false, name: existing.name, type: type || 'scalar', id: existing.getId?.() || existing.id};
        if (typeof workspace.createVariable !== 'function') throw new Error('This editor version does not expose Blockly variable creation.');
        const variable = workspace.createVariable(name, type);
        if (!variable) throw new Error('The editor could not create that variable.');
        findVm()?.refreshWorkspace?.();
        return {created: true, name: variable.name, type: type || 'scalar', id: variable.getId?.() || variable.id};
    }

    function xmlElement(name, attributes = {}) {
        const element = document.createElement(name);
        for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
        return element;
    }

    function buildScript() {
        const {library, workspace} = findWorkspace();
        const blocks = payload.blocks;
        if (!Array.isArray(blocks) || blocks.length < 2 || blocks.length > 32) throw new Error('A script needs 2–32 blocks.');
        if (blocks[0]?.opcode !== 'event_whenflagclicked') throw new Error('A script must start with the green-flag event block.');
        const variables = workspace.getAllVariables();
        const prepared = blocks.map((entry, index) => {
            const definition = catalog[entry?.opcode];
            if (!definition || (index === 0 ? definition.kind !== 'hat' : definition.kind !== 'statement')) throw new Error(`Unsupported block at position ${index + 1}: ${String(entry?.opcode)}.`);
            if (!library.Blocks?.[entry.opcode]) throw new Error(`This editor does not provide the ${entry.opcode} block.`);
            const values = entry.values || {};
            for (const key of Object.keys(values)) if (!Object.hasOwn(definition.values, key)) throw new Error(`Unknown input ${key} for ${entry.opcode}.`);
            const variable = definition.variable ? variables.find(item => item.name === entry.variableName && (item.type || '') === '') : null;
            if (definition.variable && !variable) throw new Error(`Create scalar variable “${entry.variableName}” before using it in a script.`);
            return {entry, definition, variable};
        });
        const xml = xmlElement('xml', {xmlns: 'http://www.w3.org/1999/xhtml'});
        let previous = null;
        for (let index = 0; index < prepared.length; index++) {
            const {entry, definition, variable} = prepared[index];
            const blockNode = xmlElement('block', {type: entry.opcode, ...(index === 0 ? {x: 48, y: 48} : {})});
            if (variable) {
                const field = xmlElement('field', {name: 'VARIABLE', id: variable.getId?.() || variable.id});
                field.textContent = variable.name;
                blockNode.append(field);
            }
            for (const [inputName, inputType] of Object.entries(definition.values)) {
                if (!Object.hasOwn(entry.values || {}, inputName)) continue;
                const valueNode = xmlElement('value', {name: inputName});
                const shadowNode = xmlElement('shadow', {type: inputType === 'number' ? 'math_number' : 'text'});
                const fieldNode = xmlElement('field', {name: inputType === 'number' ? 'NUM' : 'TEXT'});
                fieldNode.textContent = String(entry.values[inputName]);
                shadowNode.append(fieldNode);
                valueNode.append(shadowNode);
                blockNode.append(valueNode);
            }
            if (previous) {
                const next = xmlElement('next');
                next.append(blockNode);
                previous.append(next);
            } else {
                xml.append(blockNode);
            }
            previous = blockNode;
        }
        if (!library.Xml?.domToWorkspace) throw new Error('This editor version does not expose block import support.');
        const createdIds = library.Xml.domToWorkspace(xml, workspace);
        findVm()?.refreshWorkspace?.();
        return {created: true, blockCount: prepared.length, blockIds: Array.isArray(createdIds) ? createdIds : []};
    }

    const vm = findVm();
    if (action === 'get_status') return getStatus();
    if (action === 'inspect_workspace') return inspectWorkspace();
    if (action === 'create_variable') return createVariable();
    if (action === 'build_script') return buildScript();
    if (!vm) throw new Error('Could not access the editor VM. Reopen the editor and try again.');
    if (action === 'start_project') {
        if (typeof vm.greenFlag !== 'function') throw new Error('This editor does not expose green-flag control.');
        vm.greenFlag();
        return {started: true};
    }
    if (action === 'stop_project') {
        if (typeof vm.stopAll !== 'function') throw new Error('This editor does not expose stop control.');
        vm.stopAll();
        return {stopped: true};
    }
    if (action === 'set_turbo_mode') {
        if (typeof vm.setTurboMode !== 'function') throw new Error('Turbo mode is not available in this editor.');
        vm.setTurboMode(Boolean(payload.enabled));
        return {turboMode: Boolean(vm.runtime?.turboMode)};
    }
    throw new Error(`Unsupported editor action: ${String(action)}.`);
}

async function pollLoop(generation) {
    if (polling) return;
    polling = true;
    try {
        while (generation === pollingGeneration) {
            const settings = await getSettings();
            if (!settings.bridgeToken) {
                health.serverReachable = false;
                health.lastError = 'Add the pairing token in extension Settings.';
                return;
            }
            try {
                const ping = await fetch(`${BRIDGE_URL}/v1/ping`, {
                    headers: {Authorization: `Bearer ${settings.bridgeToken}`},
                    cache: 'no-store'
                });
                if (!ping.ok) throw new Error(`Local server responded with HTTP ${ping.status}.`);
                health.serverReachable = true;
                health.lastContact = Date.now();
                health.lastError = null;
                const response = await fetch(`${BRIDGE_URL}/v1/next`, {
                    headers: {Authorization: `Bearer ${settings.bridgeToken}`},
                    cache: 'no-store'
                });
                if (!response.ok) throw new Error(`Local server responded with HTTP ${response.status}.`);
                const body = await response.json();
                health.serverReachable = true;
                health.lastContact = Date.now();
                health.lastError = null;
                if (body.command) {
                    try {
                        const result = await executeCommand(body.command);
                        await sendReply(body.command.id, result, null);
                    } catch (error) {
                        await sendReply(body.command.id, null, error.message || 'Editor command failed.');
                    }
                }
            } catch (error) {
                health.serverReachable = false;
                health.lastError = error.message || 'Local MCP server is unavailable.';
                await wait(2000);
            }
        }
    } finally {
        polling = false;
        if (generation !== pollingGeneration) void startPolling();
    }
}

function startPolling() {
    pollingGeneration += 1;
    void pollLoop(pollingGeneration);
}

async function getUiStatus() {
    const settings = await getSettings();
    let editor = null;
    try {
        const tab = await chooseEditorTab();
        editor = {title: tab.title || 'Scratch editor', url: tab.url, active: Boolean(tab.active)};
    } catch {
        editor = null;
    }
    return {
        ...health,
        paired: Boolean(settings.bridgeToken),
        editor,
        capabilities: settings.capabilities,
        confirmEdits: Boolean(settings.confirmEdits)
    };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === 'SCRATCH_AGENT_GET_STATUS') {
        void getUiStatus().then(sendResponse).catch(error => sendResponse({error: error.message}));
        return true;
    }
    return false;
});

chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === 'local' && (changes.bridgeToken || changes.capabilities || changes.confirmEdits)) startPolling();
});

chrome.runtime.onInstalled.addListener(startPolling);
chrome.runtime.onStartup.addListener(startPolling);
startPolling();
