import {test, expect, chromium} from '@playwright/test';
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
test('real MV3 first-pair keeps verified identity visible in full-tab options', async ({}, testInfo) => {
    const clientId = randomUUID(), sessionId = randomUUID();
    const bridge = createServer((request, response) => {
        if (request.headers.origin) response.setHeader('Access-Control-Allow-Origin', request.headers.origin);
        response.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
        if (request.method === 'OPTIONS') { response.writeHead(204).end(); return; }
        const reply = () => response.writeHead(200, {'Content-Type': 'application/json'}).end(JSON.stringify({ok: true, clientId, sessionId, command: null, serverVersion: '1.10.0-beta'}));
        request.resume(); reply();
    });
    await new Promise(resolve => bridge.listen(0, '127.0.0.1', resolve));
    const directory = await mkdtemp(join(tmpdir(), 'scratch-pair-ui-'));
    let context;
    try {
        const path = fileURLToPath(new URL('../extension', import.meta.url));
        context = await chromium.launchPersistentContext(directory, {channel: 'chromium', headless: true, viewport: testInfo.project.use.viewport, args: [`--disable-extensions-except=${path}`, `--load-extension=${path}`]});
        const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
        const page = await context.newPage(); await page.goto(`chrome-extension://${new URL(worker.url()).host}/options.html`);
        const errors = []; page.on('pageerror', error => errors.push(error.message));
        await expect(page.locator('[data-capability="createVariables"]')).not.toBeChecked();
        await page.locator('#bridge-url').fill(`http://127.0.0.1:${bridge.address().port}`);
        await page.locator('#pair-token').fill('test-only-' + 'a'.repeat(40));
        for (let attempt = 0; attempt < 3; attempt++) {
            await page.getByRole('button', {name: 'Test & connect'}).click();
            await expect(page.locator('#pair-feedback')).toHaveAttribute('data-state', 'success');
            await expect(page.locator('#client-id')).toHaveText(clientId);
        }
        const status = await page.evaluate(() => chrome.runtime.sendMessage({type: 'SCRATCH_AGENT_GET_STATUS'}));
        expect(status.clientId).toBe(clientId); expect(status.serverReachable).toBe(true);
        expect(Object.entries(status.capabilities).filter(([, enabled]) => enabled).map(([key]) => key)).toEqual(['readWorkspace']);
        expect(errors).toEqual([]);
    } finally {
        await context?.close(); bridge.closeAllConnections(); await new Promise(resolve => bridge.close(resolve));
        await rm(directory, {recursive: true, force: true, maxRetries: 3});
    }
});
