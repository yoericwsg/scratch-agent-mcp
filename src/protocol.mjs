import {BLOCK_CATALOG, ACTION_CAPABILITY, normalizeScriptBlocks, validateVariableRequest, validateImage, physicsScript, fail} from './core.mjs';
export const PROTOCOL_VERSION = '2025-03-26';
const string = (maxLength = 500) => ({type: 'string', maxLength});
const id = {...string(100), minLength: 1};
const integer = (minimum, maximum) => ({type: 'integer', minimum, maximum});
const number = (minimum, maximum) => ({type: 'number', minimum, maximum});
const bool = {type: 'boolean'};
const object = (properties = {}, required = []) => ({type: 'object', properties, required, additionalProperties: false});
const ref = {$ref: '#/$defs/block'};
const blockVariants = Object.entries(BLOCK_CATALOG).map(([opcode, def]) => object({opcode: {const: opcode}, values: object(Object.fromEntries(Object.entries(def.values).map(([key, type]) => [key, type === 'boolean' ? ref : {anyOf: [string(), {type: 'number'}, ref]}])), Object.entries(def.values).filter(([, type]) => type === 'boolean').map(([key]) => key)), ...(Object.keys(def.fields).length ? {fields: object(Object.fromEntries(Object.entries(def.fields).map(([key, allowed]) => [key, Array.isArray(allowed) ? {type: 'string', enum: allowed} : string()])), Object.keys(def.fields))} : {}), ...(def.variable ? {variableName: {...string(80), minLength: 1}} : {}), ...(def.list ? {listName: {...string(80), minLength: 1}} : {}), ...(def.substacks ? {substack: {type: 'array', minItems: 1, maxItems: 200, items: ref}} : {}), ...(def.substacks === 2 ? {substack2: {type: 'array', minItems: 1, maxItems: 200, items: ref}} : {})}, ['opcode', ...(Object.keys(def.fields).length ? ['fields'] : []), ...(def.variable ? ['variableName'] : []), ...(def.list ? ['listName'] : []), ...(def.substacks ? ['substack'] : []), ...(def.substacks === 2 ? ['substack2'] : [])]));
const tools = [];
function tool(name, action, description, properties = {}, required = [], {read = false, destructive = false, idempotent = false} = {}) {
    const inputSchema = object({...properties, ...(!read ? {idempotencyKey: {...string(100), minLength: 1}} : {})}, required);
    if (action === 'build_script') inputSchema.$defs = {block: {oneOf: blockVariants}};
    tools.push({name: `scratch_${name}`, action, description, inputSchema, annotations: {readOnlyHint: read, destructiveHint: destructive, idempotentHint: read || idempotent, openWorldHint: false}});
}
tool('status', 'get_status', 'Read the selected editor session, stable client ID, capabilities and connection state.', {}, [], {read: true});
tool('inspect_workspace', 'inspect_workspace', 'Read bounded blocks, trees, media metadata, variables, lists, clones and selection. No credentials or remote project APIs.', {maxBlocks: integer(1, 500)}, [], {read: true});
tool('create_variable', 'create_variable', 'Create a local scalar variable or list with browser approval.', {name: {...string(80), minLength: 1}, type: {enum: ['scalar', 'list']}}, ['name']);
tool('build_script', 'build_script', 'Import a validated nested script starting with an event hat. Only existing variables, lists, broadcasts and loaded extensions may be referenced.', {blocks: {type: 'array', minItems: 2, maxItems: 200, items: ref}}, ['blocks']);
tool('start_project', 'start_project', 'Run the green flag; requires playback permission and approval.');
tool('stop_project', 'stop_project', 'Stop running scripts; requires playback permission and approval.', {}, [], {idempotent: true});
tool('set_turbo_mode', 'set_turbo_mode', 'Set VM turbo mode with separate permission.', {enabled: bool}, ['enabled'], {idempotent: true});
tool('create_list', 'create_list', 'Create a list in the selected target with separate list permission.', {name: {...string(80), minLength: 1}}, ['name']);
tool('move_blocks', 'move_blocks', 'Move a top-level stack or attach/detach a subtree by ID. Empty connections only; never overwrites another stack.', {blockId: id, parentId: id, inputName: string(80), detach: bool, x: number(-100000, 100000), y: number(-100000, 100000)}, ['blockId'], {destructive: true});
tool('duplicate_blocks', 'duplicate_blocks', 'Duplicate a selected block subtree with fresh IDs and an offset.', {blockId: id, x: number(-100000, 100000), y: number(-100000, 100000)}, ['blockId']);
tool('delete_blocks', 'delete_blocks', 'Delete a block subtree. Requires confirm=true and an unskippable one-time browser approval.', {blockId: id, confirm: {const: true}}, ['blockId', 'confirm'], {destructive: true});
tool('list_costumes', 'list_costumes', 'Read costume and backdrop metadata without media bytes.', {stage: bool}, [], {read: true});
const media = {name: {...string(80), minLength: 1}, dataUrl: string(7 * 1024 * 1024), format: {enum: ['png', 'svg']}, centerX: number(0, 4096), centerY: number(0, 4096)};
tool('create_costume', 'create_costume', 'Create a blank SVG or a validated local PNG/SVG data URL costume. No remote fetches.', media, ['name']);
tool('set_costume', 'set_costume', 'Select a costume by zero-based index.', {index: integer(0, 999)}, ['index'], {idempotent: true});
tool('rename_costume', 'rename_costume', 'Rename a costume by zero-based index.', {index: integer(0, 999), name: {...string(80), minLength: 1}}, ['index', 'name'], {idempotent: true});
tool('delete_costume', 'delete_costume', 'Delete a costume after explicit confirmation. The last costume cannot be removed.', {index: integer(0, 999), confirm: {const: true}}, ['index', 'confirm'], {destructive: true});
tool('add_backdrop', 'add_backdrop', 'Create a backdrop on the stage from a blank SVG or local data URL.', media, ['name']);
tool('set_backdrop', 'set_backdrop', 'Select a stage backdrop by zero-based index.', {index: integer(0, 999)}, ['index'], {idempotent: true});
tool('get_runtime_state', 'get_runtime_state', 'Read bounded non-cloud variable/list values and sprite transforms locally.', {}, [], {read: true});
tool('reset_runtime', 'reset_runtime', 'Stop scripts, reset timer, remove clones and disable turbo. Does not restart or rewrite project code/data.', {confirm: {const: true}}, ['confirm'], {destructive: true, idempotent: true});
tool('watch_idle', 'watch_idle', 'Start/stop a bounded, opt-in metadata watcher. Changes are delivered through MCP logging notifications. No variable values leave the editor.', {enabled: bool, intervalMs: integer(1000, 60000), durationSeconds: integer(1, 300)}, ['enabled']);
tool('capture_diagnostic', 'capture_diagnostic', 'Capture only the local stage and metadata, not browser chrome. Fully masked by default. Always requires one-time browser approval; saved locally and never returned as image bytes.', {confirm: {const: true}}, ['confirm']);
tool('build_physics_script', 'build_physics_script', 'Build a finite gravity/jump/edge-bounce helper using regular Scratch blocks. Requires physics, variable and script permissions; does not run it.', {gravity: number(-10, -0.01), jumpStrength: number(0, 50), speed: number(0, 20), groundY: number(-180, 180), frames: integer(1, 3600)}, []);
export const TOOLS = Object.freeze(tools);
export const toolForAction = action => TOOLS.find(t => t.action === action);
// Small, bounded JSON Schema validator shared by both trust boundaries. No eval/code generation.
export function validateSchema(value, schema, root = schema, depth = 0, path = 'arguments') {
    if (depth > 128) fail('LIMIT_EXCEEDED', 'Input nesting exceeds the safe limit.');
    if (schema.$ref) return validateSchema(value, root.$defs?.[schema.$ref.split('/').pop()], root, depth + 1, path);
    if (!schema) fail('INVALID_SCHEMA', 'Unresolved schema.');
    if (schema.anyOf || schema.oneOf) {
        if (schema.oneOf && value && typeof value === 'object' && typeof value.opcode === 'string') {
            const variant = schema.oneOf.find(v => v.properties?.opcode?.const === value.opcode);
            if (!variant) fail('INVALID_ARGUMENT', `${path} uses an unsupported opcode.`);
            return validateSchema(value, variant, root, depth + 1, path);
        }
        let matches = 0;
        for (const variant of schema.anyOf || schema.oneOf) { try { validateSchema(value, variant, root, depth + 1, path); matches++; if (schema.anyOf) return; } catch (error) { if (error.code !== 'INVALID_ARGUMENT') throw error; } }
        if (schema.oneOf && matches === 1) return;
        fail('INVALID_ARGUMENT', `${path} does not match a supported block/value shape.`);
    }
    if (Object.hasOwn(schema, 'const') && value !== schema.const) fail('INVALID_ARGUMENT', `${path} must equal ${String(schema.const)}.`);
    if (schema.enum && !schema.enum.includes(value)) fail('INVALID_ARGUMENT', `${path} is not an allowed option.`);
    if (schema.type === 'object') {
        if (!value || typeof value !== 'object' || Array.isArray(value)) fail('INVALID_ARGUMENT', `${path} must be an object.`);
        for (const key of Object.keys(value)) { if (!Object.hasOwn(schema.properties, key)) fail('INVALID_ARGUMENT', `Unsupported property ${key} in ${path}.`); validateSchema(value[key], schema.properties[key], root, depth + 1, `${path}.${key}`); }
        for (const key of schema.required || []) if (!Object.hasOwn(value, key)) fail('INVALID_ARGUMENT', `${path}.${key} is required.`);
    } else if (schema.type === 'array') {
        if (!Array.isArray(value) || value.length < (schema.minItems || 0) || value.length > schema.maxItems) fail('INVALID_ARGUMENT', `${path} has an invalid array length.`);
        for (const item of value) validateSchema(item, schema.items, root, depth + 1, path);
    } else if (schema.type === 'string') {
        if (typeof value !== 'string' || value.length < (schema.minLength || 0) || value.length > schema.maxLength || value.includes('\0')) fail('INVALID_ARGUMENT', `${path} has invalid text length/type.`);
    } else if (schema.type === 'boolean' && typeof value !== 'boolean') fail('INVALID_ARGUMENT', `${path} must be a boolean.`);
    else if (['number', 'integer'].includes(schema.type) && (!Number.isFinite(value) || (schema.type === 'integer' && !Number.isInteger(value)) || value < schema.minimum || value > schema.maximum)) fail('INVALID_ARGUMENT', `${path} is outside its numeric range.`);
}
export function validateAction(action, args = {}, limits) {
    const def = toolForAction(action);
    if (!def || !ACTION_CAPABILITY[action]) fail('UNKNOWN_ACTION', `Unsupported editor action: ${String(action)}.`);
    validateSchema(args, def.inputSchema);
    if (action === 'build_script') return {...args, blocks: normalizeScriptBlocks(args.blocks, limits)};
    if (action === 'create_variable') return {...args, ...validateVariableRequest(args)};
    if (action === 'create_list') return {...args, name: validateVariableRequest({name: args.name, type: 'list'}).name};
    if (action === 'build_physics_script') { normalizeScriptBlocks(physicsScript(args), limits); return {...args}; }
    if (['create_costume', 'add_backdrop'].includes(action)) {
        const metadata = validateImage(args.dataUrl, limits);
        if (args.format && args.format !== metadata.format) fail('INVALID_MEDIA', 'format does not match the data URL.');
        if ((args.centerX ?? 0) > metadata.width || (args.centerY ?? 0) > metadata.height) fail('INVALID_MEDIA', 'Rotation center must fit within the image dimensions.');
    }
    if (action === 'move_blocks' && ((args.parentId && (args.x !== undefined || args.y !== undefined || args.detach)) || (!args.parentId && args.inputName))) fail('INVALID_ARGUMENT', 'Choose coordinates/detach or a parent connection, not both.');
    return {...args};
}
