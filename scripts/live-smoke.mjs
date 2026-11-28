// Explicit opt-in LIVE acceptance. Uses a fresh browser profile and unsaved blank projects only.
import {chromium} from 'playwright';
import {mkdtemp, mkdir, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {randomBytes, randomUUID} from 'node:crypto';
import {createServer} from 'node:net';
import assert from 'node:assert/strict';
const root = fileURLToPath(new URL('../', import.meta.url));
const directory = await mkdtemp(join(tmpdir(), 'scratch-live-'));
const token = randomBytes(32).toString('hex'), clientId = randomUUID();
const probe = createServer(); await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve)); const port = probe.address().port; await new Promise(resolve => probe.close(resolve));
await mkdir(join(directory, 'device')); await writeFile(join(directory, 'device/config.json'), JSON.stringify({token, clientId, port}), {mode: 0o600});
let child, context, options, buffer = '', rpcNumber = 0, failure, phase = 'launch';
const pending = new Map();
const observations = [];
function timeout(promise, ms, description) { return new Promise((resolve, reject) => { const timer = setTimeout(() => reject(new Error(`${description} timed out`)), ms); promise.then(value => { clearTimeout(timer); resolve(value); }, error => { clearTimeout(timer); reject(error); }); }); }
function rpc(name, args = {}) {
    const id = ++rpcNumber;
    const result = new Promise((resolve, reject) => { pending.set(id, {resolve, reject}); });
    child.stdin.write(JSON.stringify({jsonrpc: '2.0', id, method: 'tools/call', params: {name, arguments: args}}) + '\n');
    return timeout(result, 65000, name).then(response => { const value = JSON.parse(response.result.content[0].text); if (response.result.isError) throw new Error(`${name}: ${value.code}: ${value.message}`); return value; });
}
async function approved(page, name, args) {
    const result = rpc(name, args);
    result.catch(() => {}); // Keep failures handled while keyboard approval is being awaited.
    // Closed shadow DOM is intentional. Exercise the actual modal using keyboard navigation.
    await page.locator('#scratch-agent-approval').waitFor({state: 'attached', timeout: 20000});
    await page.keyboard.press('Tab'); await page.keyboard.press('Enter');
    return result;
}
try {
    let ready;
    const readiness = new Promise(resolve => { ready = resolve; });
    child = spawn(process.execPath, [join(root, 'src/server.mjs')], {cwd: root, env: {...process.env, SCRATCH_AGENT_CONFIG_DIR: join(directory, 'device')}, stdio: ['pipe', 'pipe', 'pipe']});
    child.stdout.on('data', chunk => {
        buffer += chunk;
        let nl;
        while ((nl = buffer.indexOf('\n')) >= 0) { const line = buffer.slice(0, nl); buffer = buffer.slice(nl + 1); const message = JSON.parse(line); const waiter = pending.get(message.id); if (waiter) { pending.delete(message.id); waiter.resolve(message); } }
    });
    child.stderr.on('data', chunk => { if (String(chunk).includes('BRIDGE_READY')) ready(); });
    await timeout(readiness, 10000, 'Bridge startup');
    const extension = resolve(root, 'extension');
    context = await chromium.launchPersistentContext(join(directory, 'browser'), {channel: 'chromium', headless: true, args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]});
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker', {timeout: 15000});
    const extensionId = new URL(worker.url()).host;
    const errors = [];
    context.on('weberror', event => { errors.push(event.error().message); });
    options = await context.newPage(); await options.goto(`chrome-extension://${extensionId}/options.html`);
    phase = 'first pairing';
    await options.locator('#bridge-url').fill(`http://127.0.0.1:${port}`); await options.locator('#pair-token').fill(token);
    await options.getByRole('button', {name: 'Test & connect', exact: true}).click();
    await options.waitForFunction(() => ['success', 'error'].includes(document.querySelector('#pair-feedback').dataset.state), null, {timeout: 15000});
    assert.equal(await options.locator('#pair-feedback').getAttribute('data-state'), 'success', await options.locator('#pair-feedback').textContent());
    assert.equal(await options.locator('#client-id').textContent(), clientId);
    phase = 'explicit capability setup';
    await options.locator('#more-capabilities > summary').click();
    for (const key of ['createVariables', 'createLists', 'editScripts', 'moveDelete', 'controlPlayback', 'turboMode', 'costumes', 'physics', 'idleWatcher', 'diagnostics']) await options.locator(`[data-capability="${key}"]`).locator('..').click();
    await options.locator('#advanced-settings > summary').click();
    await options.locator('#diagnosticCapture').check(); await options.locator('#save-settings').click();
    await options.waitForFunction(() => document.querySelector('#permission-feedback').dataset.state === 'success');
    observations.push('MV3 loaded; first-pair UI succeeded with expected stable client ID; explicit capabilities saved.');
    for (const [editor, url] of [['Scratch', 'https://scratch.mit.edu/projects/editor/'], ['TurboWarp', 'https://turbowarp.org/editor']]) {
        phase = `${editor} editor detection`;
        const page = await context.newPage(); await page.goto(url, {waitUntil: 'domcontentloaded', timeout: 60000});
        await page.locator('.blocklySvg').first().waitFor({state: 'visible', timeout: 90000}); await page.bringToFront();
        const status = await rpc('scratch_status'); assert.equal(status.editor, editor); assert.equal(status.clientId, clientId);
        const variable = await approved(page, 'scratch_create_variable', {name: 'agent smoke score'}); assert.ok(variable.id);
        const list = await approved(page, 'scratch_create_list', {name: 'agent smoke list'}); assert.ok(list.id);
        const script = await approved(page, 'scratch_build_script', {blocks: [{opcode: 'event_whenflagclicked'}, {opcode: 'looks_say', values: {MESSAGE: 'Local agent smoke test'}}]}); assert.ok(script.created); assert.ok(script.blockIds.length >= 2);
        const costume = await approved(page, 'scratch_create_costume', {name: 'Agent blank test'}); assert.equal(costume.created, true);
        const png = await page.evaluate(() => { const canvas = document.createElement('canvas'); canvas.width = 8; canvas.height = 8; const context = canvas.getContext('2d'); context.fillStyle = '#ffab19'; context.fillRect(0, 0, 8, 8); return canvas.toDataURL('image/png'); });
        assert.equal((await approved(page, 'scratch_create_costume', {name: 'Agent PNG test', dataUrl: png, format: 'png', centerX: 4, centerY: 4})).created, true);
        const svg = 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="#4c97ff"/></svg>').toString('base64');
        assert.equal((await approved(page, 'scratch_create_costume', {name: 'Agent SVG test', dataUrl: svg, format: 'svg', centerX: 4, centerY: 4})).created, true);
        const media = await rpc('scratch_list_costumes');
        const costumeIndex = media.costumes.at(-1).index;
        await approved(page, 'scratch_set_costume', {index: costumeIndex});
        await approved(page, 'scratch_rename_costume', {index: costumeIndex, name: 'Agent renamed test'});
        await approved(page, 'scratch_delete_costume', {index: costumeIndex, confirm: true});
        const backdrop = await approved(page, 'scratch_add_backdrop', {name: 'Agent blank backdrop'}); assert.equal(backdrop.created, true);
        const backdrops = await rpc('scratch_list_costumes', {stage: true});
        await approved(page, 'scratch_set_backdrop', {index: backdrops.costumes.at(-1).index});
        const physics = await approved(page, 'scratch_build_physics_script', {frames: 10}); assert.equal(physics.bounded, true);
        const moved = await approved(page, 'scratch_move_blocks', {blockId: script.blockIds[0], x: 160, y: 160}); assert.equal(moved.moved, true);
        const duplicate = await approved(page, 'scratch_duplicate_blocks', {blockId: script.blockIds[0]}); assert.ok(duplicate.blockId);
        const deleted = await approved(page, 'scratch_delete_blocks', {blockId: duplicate.blockId, confirm: true}); assert.equal(deleted.deleted, true);
        const start = await approved(page, 'scratch_watch_idle', {enabled: true, durationSeconds: 10, intervalMs: 1000}); assert.equal(start.watching, true);
        assert.equal((await rpc('scratch_status')).editor, editor);
        assert.equal((await rpc('scratch_watch_idle', {enabled: false})).watching, false);
        const diagnostic = await approved(page, 'scratch_capture_diagnostic', {confirm: true}); assert.equal(diagnostic.saved, true); assert.equal(diagnostic.redacted, true);
        await approved(page, 'scratch_set_turbo_mode', {enabled: true});
        await approved(page, 'scratch_set_turbo_mode', {enabled: false});
        await approved(page, 'scratch_start_project');
        await approved(page, 'scratch_stop_project');
        await approved(page, 'scratch_reset_runtime', {confirm: true});
        assert.ok((await rpc('scratch_get_runtime_state')).targets.length);
        const workspace = await rpc('scratch_inspect_workspace', {maxBlocks: 200}); assert.ok(workspace.blockCount > 2);
        observations.push(`${editor}: status, variable/list, nested script, blank costume, physics, move/duplicate/guarded delete, idle start/stop, concurrent status and local masked diagnostic passed.`);
        await page.close();
    }
    assert.deepEqual(errors, []);
} catch (error) {
    const status = options ? await options.evaluate(() => chrome.runtime.sendMessage({type: 'SCRATCH_AGENT_GET_STATUS'})).catch(() => null) : null;
    failure = new Error(`${phase}: ${error.message} · connection: ${JSON.stringify(status)}${options ? ' · UI: ' + await options.locator('#pair-feedback').textContent().catch(() => 'unavailable') : ''}`);
}
finally {
    await context?.close();
    if (child) { child.stdin.end(); await timeout(new Promise(resolve => child.once('exit', resolve)), 5000, 'Server shutdown').catch(() => child.kill()); }
    await rm(directory, {recursive: true, force: true, maxRetries: 3});
}
for (const line of observations) console.log(`PASS: ${line}`);
if (failure) { console.error(`LIVE_ACCEPTANCE_FAILED: ${String(failure.message).replaceAll(token, '[redacted]')}`); process.exitCode = 1; }
else console.log('Live acceptance passed in isolated Chromium against Scratch and TurboWarp.');
console.log('(c) reserved vortex studios');
