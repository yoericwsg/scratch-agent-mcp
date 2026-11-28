export const BLOCK_CATALOG = Object.freeze({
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
});

const MAX_BLOCKS_PER_SCRIPT = 32;
const MAX_TEXT_LENGTH = 500;

function assertText(value, label, maxLength = MAX_TEXT_LENGTH) {
    if (typeof value !== 'string' || value.length > maxLength) {
        throw new Error(`${label} must be a string of at most ${maxLength} characters.`);
    }
    return value;
}

function assertNumericValue(value, label) {
    if (typeof value !== 'number' && typeof value !== 'string') {
        throw new Error(`${label} must be a number or numeric string.`);
    }
    if (typeof value === 'string' && value.trim() === '') {
        throw new Error(`${label} must be a number or numeric string.`);
    }
    const number = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(number) || Math.abs(number) > 100000) {
        throw new Error(`${label} must be a finite number between -100000 and 100000.`);
    }
    return String(number);
}

export function normalizeScriptBlocks(blocks) {
    if (!Array.isArray(blocks) || blocks.length < 2 || blocks.length > MAX_BLOCKS_PER_SCRIPT) {
        throw new Error(`blocks must contain 2 to ${MAX_BLOCKS_PER_SCRIPT} entries.`);
    }
    if (blocks[0]?.opcode !== 'event_whenflagclicked') {
        throw new Error('A script must start with event_whenflagclicked.');
    }

    return blocks.map((entry, index) => {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
            throw new Error(`blocks[${index}] must be an object.`);
        }
        for (const key of Object.keys(entry)) {
            if (!['opcode', 'values', 'variableName'].includes(key)) {
                throw new Error(`Unsupported property ${key} at blocks[${index}].`);
            }
        }
        const definition = BLOCK_CATALOG[entry.opcode];
        if (!definition || (index === 0 ? definition.kind !== 'hat' : definition.kind !== 'statement')) {
            throw new Error(`Unsupported block at blocks[${index}]: ${String(entry.opcode)}.`);
        }

        const values = entry.values ?? {};
        if (!values || typeof values !== 'object' || Array.isArray(values)) {
            throw new Error(`blocks[${index}].values must be an object.`);
        }
        const allowedInputs = Object.keys(definition.values);
        for (const key of Object.keys(values)) {
            if (!allowedInputs.includes(key)) {
                throw new Error(`Input ${key} is not supported by ${entry.opcode}.`);
            }
        }

        const normalizedValues = {};
        for (const [inputName, inputType] of Object.entries(definition.values)) {
            const value = values[inputName];
            if (value === undefined) continue;
            normalizedValues[inputName] = inputType === 'number'
                ? assertNumericValue(value, `blocks[${index}].values.${inputName}`)
                : assertText(value, `blocks[${index}].values.${inputName}`);
        }

        let variableName;
        if (definition.variable) {
            variableName = assertText(entry.variableName, `blocks[${index}].variableName`, 80).trim();
            if (!variableName) throw new Error(`blocks[${index}].variableName cannot be empty.`);
        } else if (entry.variableName !== undefined) {
            throw new Error(`variableName is only valid for variable blocks.`);
        }

        return {opcode: entry.opcode, values: normalizedValues, ...(variableName ? {variableName} : {})};
    });
}

export function validateVariableRequest(args) {
    const name = assertText(args?.name, 'name', 80).trim();
    if (!name) throw new Error('Variable name cannot be empty.');
    if (/\u0000/.test(name)) throw new Error('Variable name contains an unsupported character.');
    const type = args?.type ?? 'scalar';
    if (type !== 'scalar' && type !== 'list') throw new Error('type must be "scalar" or "list".');
    return {name, type};
}

export function capabilityForAction(action) {
    switch (action) {
    case 'get_status':
    case 'inspect_workspace':
        return 'readWorkspace';
    case 'create_variable':
        return 'createVariables';
    case 'build_script':
        return 'editScripts';
    case 'start_project':
    case 'stop_project':
        return 'controlPlayback';
    case 'set_turbo_mode':
        return 'turboMode';
    default:
        return null;
    }
}
