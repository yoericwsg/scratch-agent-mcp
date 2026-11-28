const sensitive = /token|authorization|secret|cookie|password|dataurl|binary|screenshot|image|blocks|variables|lists|payload|result|reason/i;
export function redact(value, depth = 0) {
    if (depth > 8) return '[bounded]';
    if (typeof value === 'string') return value.replace(/Bearer\s+\S+/gi, 'Bearer [redacted]').replace(/\b(?:gh[pousr]_[\w]+|github_pat_[\w]+|[a-f0-9]{64})\b/gi, '[redacted]').replace(/data:[^\s]+/gi, '[data redacted]').slice(0, 1000);
    if (Array.isArray(value)) return value.slice(0, 30).map(item => redact(item, depth + 1));
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).slice(0, 50).map(([key, item]) => [key, sensitive.test(key) ? '[redacted]' : redact(item, depth + 1)]));
    return value;
}
export function createLogger(write = line => process.stderr.write(line)) {
    return (level, code, details = {}) => write(`${JSON.stringify({time: new Date().toISOString(), level, code, ...redact(details)})}\n`);
}
export function structuredError(error, fallback = 'OPERATION_FAILED') {
    return {code: error?.code || fallback, message: redact(String(error?.message || 'Operation failed. Retry after checking local connection settings.'))};
}
