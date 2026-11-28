import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {BLOCK_CATALOG, normalizeScriptBlocks, physicsScript, validateImage} from '../src/core.mjs';
import {validateAction, TOOLS} from '../src/protocol.mjs';
import {ensureConfig, readConfig} from '../src/config.mjs';
import {redact, createLogger} from '../src/logging.mjs';
const flag = {opcode: 'event_whenflagclicked'};
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII=';
test('catalog covers all requested categories and >90 canonical opcodes', () => {
    assert.ok(Object.keys(BLOCK_CATALOG).length > 90);
    for (const prefix of ['motion', 'looks', 'sound', 'event', 'control', 'sensing', 'operator', 'data', 'pen', 'music']) assert.ok(Object.keys(BLOCK_CATALOG).some(key => key.startsWith(prefix + '_')));
});
test('supports nested conditions, substacks, reporters and event hats', () => {
    const blocks = [{opcode: 'event_whenkeypressed', fields: {KEY_OPTION: 'space'}}, {opcode: 'control_if_else', values: {CONDITION: {opcode: 'operator_gt', values: {OPERAND1: {opcode: 'motion_xposition'}, OPERAND2: '20'}}}, substack: [{opcode: 'looks_show'}], substack2: [{opcode: 'looks_hide'}]}];
    assert.equal(normalizeScriptBlocks(blocks)[1].substack2[0].opcode, 'looks_hide');
    assert.equal(validateAction('build_script', {blocks}).blocks.length, 2);
});
test('enforces nested total size, depth, field menus, boolean shapes and terminal blocks', () => {
    assert.throws(() => normalizeScriptBlocks([flag, {opcode: 'control_repeat', substack: Array.from({length: 200}, () => ({opcode: 'looks_show'}))}]), /at most 200/);
    assert.throws(() => normalizeScriptBlocks([flag, {opcode: 'motion_setrotationstyle', fields: {STYLE: 'invalid'}}]), /Invalid STYLE/);
    assert.throws(() => normalizeScriptBlocks([flag, {opcode: 'control_if', values: {CONDITION: 'true'}, substack: [{opcode: 'looks_hide'}]}]), /boolean reporter/);
    assert.throws(() => normalizeScriptBlocks([flag, {opcode: 'control_forever', substack: [{opcode: 'looks_show'}]}, {opcode: 'looks_hide'}]), /terminal/);
    let reporter = {opcode: 'motion_xposition'}; for (let i = 0; i < 15; i++) reporter = {opcode: 'operator_add', values: {NUM1: reporter, NUM2: 1}};
    assert.throws(() => normalizeScriptBlocks([flag, {opcode: 'motion_setx', values: {X: reporter}}]), /nesting/);
});
test('physics helper generates a validated finite script, no automatic execution', () => {
    const blocks = physicsScript(); assert.equal(blocks.at(-1).opcode, 'control_repeat');
    assert.equal(blocks.at(-1).values.TIMES, '300'); assert.ok(JSON.stringify(blocks).includes('motion_ifonedgebounce'));
    assert.deepEqual(validateAction('build_script', {blocks}).blocks, blocks);
    assert.throws(() => physicsScript({gravity: 1}), /gravity/);
    assert.throws(() => physicsScript({frames: Infinity}), /frames/);
});
test('strict schemas reject unknown nested keys and dangerous confirmation values', () => {
    for (const tool of TOOLS) assert.equal(tool.inputSchema.additionalProperties, false);
    assert.throws(() => validateAction('build_script', {blocks: [flag, {opcode: 'looks_say', values: {MESSAGE: 'hi', INJECT: 'x'}}]}), /supported block|Unsupported property/);
    assert.throws(() => validateAction('delete_blocks', {blockId: 'x', confirm: false}), /true/);
    assert.throws(() => validateAction('start_project', {enabled: true}), /Unsupported property/);
    assert.deepEqual(validateAction('create_list', {name: 'inventory'}), {name: 'inventory'});
});
test('media accepts bounded PNG/SVG and rejects URLs, oversized dimensions and active SVG', () => {
    assert.equal(validateImage(png).width, 1);
    const svg = text => 'data:image/svg+xml;base64,' + Buffer.from(text).toString('base64');
    assert.equal(validateImage(svg('<svg width="10" height="20"></svg>')).height, 20);
    for (const data of ['https://example.com/a.png', 'file:///a.png', svg('<svg width="1" height="1"><script>alert(1)</script></svg>'), svg('<svg width="5000" height="1"/>'), svg('<svg width="1" height="1" style="background:red"/>')]) assert.throws(() => validateImage(data));
    assert.throws(() => validateImage(png, {maxCostumeSize: 4}), /limit|5 MB/);
    assert.throws(() => validateAction('create_costume', {name: 'costume', dataUrl: png, format: 'svg'}), /format/);
});
test('config persists clientId across rotation and dry-run never writes', async () => {
    const root = await mkdtemp(join(tmpdir(), 'scratch-config-'));
    try {
        const directory = join(root, 'device');
        const plan = await ensureConfig({directory, dryRun: true}); assert.match(plan.clientId, /^[a-f\d-]{36}$/); assert.equal(await readConfig(directory), null);
        const initial = await ensureConfig({directory}); const rotated = await ensureConfig({directory, rotate: true});
        assert.equal(rotated.clientId, initial.clientId); assert.notEqual(rotated.token, initial.token);
        assert.equal((await readConfig(directory)).clientId, initial.clientId);
        await writeFile(join(directory, 'config.json'), '{broken');
        await assert.rejects(ensureConfig({directory}), /JSON|property/i); assert.equal(await readFile(join(directory, 'config.json'), 'utf8'), '{broken');
    } finally { await rm(root, {recursive: true, force: true}); }
});
test('structured logging redacts tokens, credentials, media and project data', () => {
    const secret = 'a'.repeat(64); let output = '';
    createLogger(line => { output += line; })('info', 'TEST', {token: secret, nested: {authorization: 'Bearer supersecret'}, payload: {blocks: 'private'}, message: `Bearer hidden ${secret} data:image/png;base64,AAAA`});
    assert.ok(!output.includes(secret)); assert.ok(!output.includes('supersecret')); assert.ok(!output.includes('private')); assert.ok(!output.includes('AAAA'));
    assert.doesNotThrow(() => JSON.parse(output)); assert.equal(redact({cookie: 'x'}).cookie, '[redacted]');
});
