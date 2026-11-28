import {test, expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
test.beforeEach(async ({page}) => {
    await page.setContent('<main>Isolated media validation fixture</main>');
    await page.evaluate(() => {
        window.assetWrites = 0;
        const target = {id: 'fixture-target', variables: {}, getName: () => 'Fixture', getCostumes: () => []};
        window.vm = {toJSON: () => '{}', editingTarget: target, runtime: {targets: [target], storage: {createAsset: () => { window.assetWrites++; throw new Error('Must not reach asset creation for invalid media.'); }}}, addCostume: async () => { throw new Error('Must not import invalid media.'); }};
        window.ScratchBlocks = {getMainWorkspace: () => ({getAllBlocks: () => [], getAllVariables: () => [], getParentSvg: () => null})};
    });
    const source = await readFile(new URL('../extension/editor.js', import.meta.url), 'utf8');
    // Local source injection is a test fixture, not a production remote-code pathway.
    await page.addScriptTag({content: source.replace('export async function', 'async function')});
});
test('decoded SVG URL escapes and namespaced active nodes fail before asset creation', async ({page}) => {
    for (const svg of [
        '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect fill="u&#114;l(https://example.invalid/x)"/></svg>',
        '<svg xmlns="http://www.w3.org/2000/svg" xmlns:s="http://www.w3.org/2000/svg" width="8" height="8"><s:script/></svg>',
        '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect fill="u\\72l(https://example.invalid/x)"/></svg>'
    ]) {
        const dataUrl = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
        const result = await page.evaluate(dataUrl => window.runEditorCommand('create_costume', {name: 'invalid', dataUrl}), dataUrl);
        expect(result.ok).toBe(false); expect(result.error.code).toBe('UNSAFE_SVG');
    }
    expect(await page.evaluate(() => window.assetWrites)).toBe(0);
});
test('malformed PNG bytes fail before VM mutation', async ({page}) => {
    const result = await page.evaluate(() => window.runEditorCommand('create_costume', {name: 'invalid', dataUrl: 'data:image/png;base64,AAAA'}));
    expect(result.ok).toBe(false); expect(result.error.code).toBe('INVALID_MEDIA');
    expect(await page.evaluate(() => window.assetWrites)).toBe(0);
});
test('expired injected commands fail before discovering or mutating the VM', async ({page}) => {
    const result = await page.evaluate(() => window.runEditorCommand('create_variable', {name: 'must not exist', commandExpiresAt: Date.now() - 1}));
    expect(result.ok).toBe(false); expect(result.error.code).toBe('COMMAND_EXPIRED');
    expect(await page.evaluate(() => window.assetWrites)).toBe(0);
});
