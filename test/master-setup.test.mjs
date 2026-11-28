import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeMcpServers, mergeOpenCodeServer} from '../scripts/master-setup.mjs';

test('merges a local MCP server without dropping existing generic servers', () => {
    const result = mergeMcpServers({
        mcpServers: {other: {command: 'other-agent', args: []}},
        theme: 'dark'
    });

    assert.equal(result.theme, 'dark');
    assert.equal(result.mcpServers.other.command, 'other-agent');
    assert.equal(result.mcpServers['scratch-agent'].args.length, 1);
    assert.match(result.mcpServers['scratch-agent'].args[0], /src[\\/]server\.mjs$/);
});

test('merges the OpenCode servers object and preserves unrelated config', () => {
    const result = mergeOpenCodeServer({
        '$schema': 'https://opencode.ai/config.json',
        mcp: {servers: {other: {type: 'local'}}, enabled: true}
    });

    assert.equal(result['$schema'], 'https://opencode.ai/config.json');
    assert.equal(result.mcp.enabled, true);
    assert.equal(result.mcp.servers.other.type, 'local');
    assert.equal(result.mcp.servers['scratch-agent'].protocol, 'legacy');
    assert.equal(Object.hasOwn(result.mcp.servers['scratch-agent'], 'enabled'), false);
    assert.equal(Object.hasOwn(result.mcp.servers['scratch-agent'], 'environment'), false);
});
