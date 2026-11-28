import test from 'node:test';
import assert from 'node:assert/strict';
import {capabilityForAction, normalizeScriptBlocks, validateVariableRequest} from '../src/core.mjs';

test('normalizes a flag script with bounded number and text inputs', () => {
    const result = normalizeScriptBlocks([
        {opcode: 'event_whenflagclicked'},
        {opcode: 'motion_movesteps', values: {STEPS: 25}},
        {opcode: 'looks_say', values: {MESSAGE: 'Ready!'}}
    ]);
    assert.deepEqual(result[1].values, {STEPS: '25'});
    assert.equal(result[2].values.MESSAGE, 'Ready!');
});

test('rejects scripts that do not begin with a hat block', () => {
    assert.throws(() => normalizeScriptBlocks([
        {opcode: 'motion_movesteps', values: {STEPS: 10}},
        {opcode: 'looks_show'}
    ]), /must start with event_whenflagclicked/);
});

test('rejects unlisted block types and unexpected inputs', () => {
    assert.throws(() => normalizeScriptBlocks([
        {opcode: 'event_whenflagclicked'},
        {opcode: 'control_if'}
    ]), /Unsupported block/);
    assert.throws(() => normalizeScriptBlocks([
        {opcode: 'event_whenflagclicked'},
        {opcode: 'motion_movesteps', values: {HACK: 1}}
    ]), /Input HACK is not supported/);
    assert.throws(() => normalizeScriptBlocks([
        {opcode: 'event_whenflagclicked'},
        {opcode: 'motion_movesteps', values: {STEPS: true}}
    ]), /must be a number or numeric string/);
    assert.throws(() => normalizeScriptBlocks([
        {opcode: 'event_whenflagclicked'},
        {opcode: 'looks_show', injected: true}
    ]), /Unsupported property injected/);
});

test('validates a variable name and type', () => {
    assert.deepEqual(validateVariableRequest({name: 'score'}), {name: 'score', type: 'scalar'});
    assert.deepEqual(validateVariableRequest({name: 'inventory', type: 'list'}), {name: 'inventory', type: 'list'});
    assert.throws(() => validateVariableRequest({name: '  '}), /cannot be empty/);
    assert.throws(() => validateVariableRequest({name: 'x', type: 'cloud'}), /scalar.*list/);
});

test('maps only known page actions to permission categories', () => {
    assert.equal(capabilityForAction('build_script'), 'editScripts');
    assert.equal(capabilityForAction('set_turbo_mode'), 'turboMode');
    assert.equal(capabilityForAction('delete_project'), null);
});
