import {BLOCK_CATALOG} from './catalog.mjs';
export {BLOCK_CATALOG} from './catalog.mjs';
export const LIMITS = Object.freeze({maxBlocks: 200, maxTextLength: 500, maxCostumeSize: 5 * 1024 * 1024, maxDimension: 4096, maxDepth: 12});
export function fail(code, message) { throw Object.assign(new Error(message), {code}); }
export function text(value, label, max = 500) {
    if (typeof value !== 'string' || value.length > max || value.includes('\0')) fail('INVALID_ARGUMENT', `${label} must be a string of at most ${max} characters without NUL.`);
    return value;
}
function numeric(value, label) {
    if (!['number', 'string'].includes(typeof value) || String(value).trim() === '' || !Number.isFinite(Number(value)) || Math.abs(Number(value)) > 100000) fail('INVALID_ARGUMENT', `${label} must be a number or numeric string between -100000 and 100000.`);
    return String(Number(value));
}
export function normalizeScriptBlocks(blocks, limits = LIMITS) {
    let count = 0;
    const maxBlocks = Math.min(limits.maxBlocks ?? LIMITS.maxBlocks, LIMITS.maxBlocks);
    const maxText = Math.min(limits.maxTextLength ?? 500, 500);
    function node(entry, context, depth) {
        if (++count > maxBlocks || depth > 12) fail('LIMIT_EXCEEDED', `A script must use at most ${maxBlocks} blocks and 12 nesting levels.`);
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) fail('INVALID_ARGUMENT', 'A block must be an object.');
        for (const key of Object.keys(entry)) if (!['opcode', 'values', 'fields', 'variableName', 'listName', 'substack', 'substack2'].includes(key)) fail('INVALID_ARGUMENT', `Unsupported property ${key} in block.`);
        const definition = BLOCK_CATALOG[entry.opcode];
        if (!definition || !context.includes(definition.kind)) fail('UNSUPPORTED_BLOCK', `Unsupported block: ${String(entry.opcode)}.`);
        const values = entry.values ?? {};
        const fields = entry.fields ?? {};
        for (const [label, object, allowed] of [['Input', values, definition.values], ['Field', fields, definition.fields]]) {
            if (!object || typeof object !== 'object' || Array.isArray(object)) fail('INVALID_ARGUMENT', `${label}s must be an object.`);
            for (const key of Object.keys(object)) if (!Object.hasOwn(allowed, key)) fail('INVALID_ARGUMENT', `${label} ${key} is not supported by ${entry.opcode}.`);
        }
        const normalized = {opcode: entry.opcode, values: {}};
        for (const [key, kind] of Object.entries(definition.values)) {
            const value = values[key];
            if (value === undefined) {
                if (kind === 'boolean') fail('INVALID_ARGUMENT', `Unsupported block shape: ${entry.opcode} requires ${key}.`);
                continue;
            }
            if (value && typeof value === 'object') normalized.values[key] = node(value, kind === 'boolean' ? ['boolean'] : ['reporter'], depth + 1);
            else if (kind === 'boolean') fail('INVALID_ARGUMENT', `${key} requires a boolean reporter block.`);
            else if (kind === 'number') normalized.values[key] = numeric(value, key);
            else {
                normalized.values[key] = text(typeof value === 'number' ? String(value) : value, key, maxText);
                if (kind === 'color' && !/^#[a-f\d]{6}$/i.test(value)) fail('INVALID_ARGUMENT', 'Color must be #RRGGBB.');
            }
        }
        if (Object.keys(fields).length) normalized.fields = {};
        for (const [key, value] of Object.entries(fields)) {
            const allowed = definition.fields[key];
            text(value, key, maxText);
            if (Array.isArray(allowed) && !allowed.includes(value)) fail('INVALID_ARGUMENT', `Invalid ${key} option.`);
            normalized.fields[key] = value;
        }
        // Explicit fields prevent importing an unintended default dropdown value.
        for (const key of Object.keys(definition.fields)) if (fields[key] === undefined) fail('INVALID_ARGUMENT', `${entry.opcode} requires field ${key}.`);
        for (const [property, enabled] of [['variableName', definition.variable], ['listName', definition.list]]) {
            if (enabled) {
                const name = text(entry[property], property, 80).trim();
                if (!name) fail('INVALID_ARGUMENT', `${property} cannot be empty.`);
                normalized[property] = name;
            } else if (entry[property] !== undefined) fail('INVALID_ARGUMENT', `${property} is not supported by ${entry.opcode}.`);
        }
        for (const [key, needed] of [['substack', definition.substacks >= 1], ['substack2', definition.substacks === 2]]) {
            if (needed) normalized[key] = sequence(entry[key], false, depth + 1);
            else if (entry[key] !== undefined) fail('INVALID_ARGUMENT', `${key} is not supported by ${entry.opcode}.`);
        }
        return normalized;
    }
    function sequence(entries, top, depth) {
        if (!Array.isArray(entries) || entries.length < (top ? 2 : 1) || entries.length > maxBlocks) fail('INVALID_ARGUMENT', `blocks must contain ${top ? 2 : 1} to ${maxBlocks} entries.`);
        if (top && BLOCK_CATALOG[entries[0]?.opcode]?.kind !== 'hat') fail('INVALID_ARGUMENT', 'A script must start with event_whenflagclicked or another supported event hat.');
        return entries.map((entry, i) => {
            if (i > 0 && BLOCK_CATALOG[entries[i - 1]?.opcode]?.terminal) fail('INVALID_ARGUMENT', 'A terminal block must end its stack.');
            return node(entry, top && i === 0 ? ['hat'] : ['statement'], depth);
        });
    }
    return sequence(blocks, true, 0);
}
export function validateVariableRequest(args) {
    const name = text(args?.name, 'name', 80).trim();
    if (!name) fail('INVALID_ARGUMENT', 'Variable name cannot be empty.');
    const type = args?.type ?? 'scalar';
    if (!['scalar', 'list'].includes(type)) fail('INVALID_ARGUMENT', 'type must be "scalar" or "list".');
    return {name, type};
}
export const ACTION_CAPABILITY = Object.freeze({get_status: 'readWorkspace', inspect_workspace: 'readWorkspace', create_variable: 'createVariables', create_list: 'createLists', build_script: 'editScripts', move_blocks: 'moveDelete', duplicate_blocks: 'editScripts', delete_blocks: 'moveDelete', start_project: 'controlPlayback', stop_project: 'controlPlayback', set_turbo_mode: 'turboMode', list_costumes: 'readWorkspace', create_costume: 'costumes', set_costume: 'costumes', rename_costume: 'costumes', delete_costume: 'costumes', add_backdrop: 'costumes', set_backdrop: 'costumes', get_runtime_state: 'readWorkspace', reset_runtime: 'controlPlayback', watch_idle: 'idleWatcher', capture_diagnostic: 'diagnostics', build_physics_script: 'physics'});
export const capabilityForAction = action => ACTION_CAPABILITY[action] || null;
export function physicsScript({gravity = -0.6, jumpStrength = 10, speed = 4, groundY = -140, frames = 300} = {}) {
    for (const [key, value, min, max] of [['gravity', gravity, -10, -0.01], ['jumpStrength', jumpStrength, 0, 50], ['speed', speed, 0, 20], ['groundY', groundY, -180, 180], ['frames', frames, 1, 3600]]) if (!Number.isFinite(value) || value < min || value > max || (key === 'frames' && !Number.isInteger(value))) fail('INVALID_ARGUMENT', `${key} must be ${min}–${max}.`);
    const block = (opcode, values = {}, extra = {}) => ({opcode, values, ...extra});
    const velocity = () => block('data_variable', {}, {variableName: 'agent velocity y'});
    const key = value => block('sensing_keypressed', {KEY_OPTION: value});
    return normalizeScriptBlocks([
        block('event_whenflagclicked'),
        block('data_setvariableto', {VALUE: 0}, {variableName: 'agent velocity y'}),
        block('control_repeat', {TIMES: frames}, {substack: [
            block('data_changevariableby', {VALUE: gravity}, {variableName: 'agent velocity y'}),
            block('motion_changeyby', {DY: velocity()}),
            block('control_if', {CONDITION: block('operator_lt', {OPERAND1: block('motion_yposition'), OPERAND2: groundY})}, {substack: [block('motion_sety', {Y: groundY}), block('data_setvariableto', {VALUE: 0}, {variableName: 'agent velocity y'}), block('control_if', {CONDITION: key('space')}, {substack: [block('data_setvariableto', {VALUE: jumpStrength}, {variableName: 'agent velocity y'})]})]}),
            block('control_if', {CONDITION: key('right arrow')}, {substack: [block('motion_changexby', {DX: speed})]}),
            block('control_if', {CONDITION: key('left arrow')}, {substack: [block('motion_changexby', {DX: -speed})]}),
            block('motion_ifonedgebounce'), block('control_wait', {DURATION: 0.02})
        ]})
    ]);
}
export function validateImage(dataUrl, {maxCostumeSize = LIMITS.maxCostumeSize} = {}) {
    if (dataUrl === undefined) return {format: 'svg', width: 1, height: 1, byteLength: 0};
    const match = typeof dataUrl === 'string' && /^data:image\/(png|svg\+xml);base64,([A-Za-z0-9+/]*={0,2})$/.exec(dataUrl);
    if (!match || match[2].length % 4 !== 0) fail('INVALID_MEDIA', 'Use a base64 PNG or SVG data URL, never a remote URL.');
    if (match[2].length > Math.ceil(Math.min(maxCostumeSize, LIMITS.maxCostumeSize) / 3) * 4) fail('MEDIA_TOO_LARGE', 'Decoded image exceeds the configured size limit (maximum 5 MB).');
    let binary;
    try { binary = atob(match[2]); } catch { fail('INVALID_MEDIA', 'Invalid base64 image.'); }
    const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
    if (!bytes.length || bytes.length > maxCostumeSize) fail('MEDIA_TOO_LARGE', 'Image is empty or exceeds the configured size limit.');
    let width, height;
    if (match[1] === 'png') {
        if (bytes.length < 33 || bytes.slice(0, 8).join(',') !== '137,80,78,71,13,10,26,10' || binary.slice(12, 16) !== 'IHDR') fail('INVALID_MEDIA', 'PNG signature or IHDR is invalid.');
        const view = new DataView(bytes.buffer);
        width = view.getUint32(16); height = view.getUint32(20);
    } else {
        const svg = new TextDecoder('utf-8', {fatal: true}).decode(bytes);
        if ((svg.match(/</g) || []).length > 20000) fail('LIMIT_EXCEEDED', 'SVG structure exceeds the safe element limit.');
        if (/<\s*(?:[\w-]+:)?(?:script|foreignObject|image|use|iframe|object|embed|style|animate\w*|set)\b|\b(?:on\w+|style)\s*=|(?:href|src)\s*=|url\s*\(|<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(svg)) fail('UNSAFE_SVG', 'SVG must be static and self-contained: no scripts, events, references, stylesheets or external content.');
        const root = /<svg\b([^>]*)>/i.exec(svg)?.[1];
        if (root === undefined) fail('INVALID_MEDIA', 'SVG root is missing.');
        width = Number(/\bwidth\s*=\s*["']([\d.]+)(?:px)?["']/i.exec(root)?.[1]);
        height = Number(/\bheight\s*=\s*["']([\d.]+)(?:px)?["']/i.exec(root)?.[1]);
        if (!width || !height) fail('INVALID_MEDIA', 'SVG needs explicit pixel width and height.');
    }
    if (![width, height].every(n => Number.isFinite(n) && n >= 1 && n <= 4096)) fail('INVALID_MEDIA', 'Image dimensions must be 1–4096 pixels per side.');
    return {format: match[1] === 'png' ? 'png' : 'svg', width, height, byteLength: bytes.length};
}
