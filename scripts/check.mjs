import {readdir, readFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root = new URL('../', import.meta.url);
let checked = 0;
async function visit(directory) {
    for (const file of await readdir(directory, {withFileTypes: true})) {
        const path = new URL(file.name + (file.isDirectory() ? '/' : ''), directory);
        if (file.isDirectory()) await visit(path);
        else if (/\.(mjs|js)$/.test(file.name)) {
            const result = spawnSync(process.execPath, ['--check', fileURLToPath(path)], {encoding: 'utf8'});
            if (result.status !== 0) throw new Error(result.stderr);
            const content = await readFile(path, 'utf8');
            if (/\beval\s*\(|new Function\s*\(/.test(content)) throw new Error(`Dynamic execution is prohibited: ${path}`);
            if (/\s+$/.test(content.split('\n').find(line => /[\t ]+$/.test(line)) || '')) throw new Error(`Trailing whitespace: ${path}`);
            checked++;
        }
    }
}
for (const folder of ['src', 'extension', 'scripts']) await visit(new URL(`${folder}/`, root));
const build = spawnSync(process.execPath, [fileURLToPath(new URL('scripts/build-extension.mjs', root)), '--check'], {encoding: 'utf8'});
if (build.status !== 0) throw new Error(build.stderr);
console.log(`Syntax, no-eval lint and generated contracts passed (${checked} files).`);
