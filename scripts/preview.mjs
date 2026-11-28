import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';

const projectRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
const webRoot = resolve(projectRoot, 'extension');
const port = Number(process.env.PORT || 4173);
const mimeTypes = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml'
};

const server = createServer(async (request, response) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
        response.writeHead(405, {'Content-Type': 'text/plain; charset=utf-8'}).end('Method not allowed');
        return;
    }
    try {
        const url = new URL(request.url || '/', `http://127.0.0.1:${port}`);
        const route = decodeURIComponent(url.pathname === '/' ? '/options.html' : url.pathname);
        const filePath = resolve(webRoot, `.${route}`);
        if (filePath !== webRoot && !filePath.startsWith(`${webRoot}${sep}`)) {
            response.writeHead(403).end('Forbidden');
            return;
        }
        const content = await readFile(filePath);
        response.writeHead(200, {
            'Content-Type': mimeTypes[extname(filePath)] || 'application/octet-stream',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff'
        });
        if (request.method === 'HEAD') response.end();
        else response.end(content);
    } catch {
        response.writeHead(404, {'Content-Type': 'text/plain; charset=utf-8'}).end('Not found');
    }
});

server.listen(port, '127.0.0.1', () => {
    console.log(`UI preview: http://127.0.0.1:${port}/options.html`);
});
