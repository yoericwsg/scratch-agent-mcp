import {join} from 'node:path';
import {ensureConfig, configDirectory, VERSION} from '../src/config.mjs';
try {
    const dryRun = process.argv.includes('--dry-run');
    const config = await ensureConfig({rotate: process.argv.includes('--rotate') || process.argv.includes('--rotate-token'), dryRun});
    console.log(`Scratch Agent MCP ${VERSION} — ${dryRun ? 'DRY RUN (no files changed)' : 'local pairing ready'}`);
    console.log(`Client ID: ${config.clientId}${dryRun ? ' (planned if not yet persisted)' : ''}`);
    console.log(`Config: ${join(configDirectory(), 'config.json')}`);
    console.log(`Token file: ${join(configDirectory(), 'pairing-token.txt')}`);
    if (!dryRun) console.log(`\nPaste this token into the extension Settings page (do not share):\n${config.token}`);
    console.log('Your MCP client launches src/server.mjs. Load unpacked in chrome://extensions or edge://extensions.');
    console.log('(c) reserved vortex studios');
} catch (error) { console.error(`SETUP_FAILED: ${error.message}`); process.exitCode = 1; }
