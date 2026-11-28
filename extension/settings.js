export const CAPABILITIES = Object.freeze({readWorkspace: 'Read workspace', createVariables: 'Create variables', createLists: 'Create lists', editScripts: 'Build / duplicate scripts', moveDelete: 'Move / delete blocks', controlPlayback: 'Control playback / reset', turboMode: 'Turbo mode', costumes: 'Costumes / backdrops', physics: 'Physics helpers', diagnostics: 'Local diagnostics', idleWatcher: 'Idle watcher'});
export const DEFAULTS = Object.freeze({settingsVersion: 110, bridgeUrl: 'http://127.0.0.1:4317', bridgeToken: '', capabilities: Object.fromEntries(Object.keys(CAPABILITIES).map(key => [key, key === 'readWorkspace'])), confirmEdits: true, confirmDeletes: true, sessionApprovalTTL: 300, maxBlocks: 200, maxTextLength: 500, maxCostumeSize: 5242880, requestTimeout: 60000, diagnosticCapture: false, redactDiagnostics: true, pollingInterval: 1000, debugLogs: false, theme: 'system'});
export function bridgeUrl(value) {
    const url = new URL(value);
    if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.username || url.password || url.search || url.hash || url.pathname !== '/' || !url.port || Number(url.port) < 1024 || Number(url.port) > 65535) throw new Error('Bridge URL must be http://127.0.0.1:PORT with port 1024–65535 and no path.');
    return url.origin;
}
export function sanitizeSettings(raw = {}) {
    const value = {...DEFAULTS};
    for (const key of Object.keys(DEFAULTS)) if (Object.hasOwn(raw, key)) value[key] = raw[key];
    value.bridgeUrl = bridgeUrl(value.bridgeUrl);
    if (typeof value.bridgeToken !== 'string' || (value.bridgeToken && !/^[\w-]{32,256}$/.test(value.bridgeToken))) throw new Error('Pairing token must contain 32–256 letters, numbers, underscores or hyphens.');
    const caps = raw.settingsVersion === 110 ? raw.capabilities : DEFAULTS.capabilities;
    value.capabilities = Object.fromEntries(Object.keys(CAPABILITIES).map(k => [k, caps?.[k] === true]));
    for (const key of ['confirmEdits', 'confirmDeletes', 'diagnosticCapture', 'redactDiagnostics', 'debugLogs']) value[key] = value[key] === true;
    for (const [key, min, max] of [['sessionApprovalTTL', 30, 900], ['maxBlocks', 2, 200], ['maxTextLength', 1, 500], ['maxCostumeSize', 1024, 5242880], ['requestTimeout', 10000, 120000], ['pollingInterval', 250, 30000]]) if (!Number.isInteger(value[key]) || value[key] < min || value[key] > max) throw new Error(`${key} must be an integer from ${min} to ${max}.`);
    if (!['system', 'light', 'dark'].includes(value.theme)) value.theme = 'system';
    value.settingsVersion = 110;
    return value;
}
