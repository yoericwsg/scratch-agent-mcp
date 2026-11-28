// Serialized verbatim by chrome.scripting.executeScript. Keep this function self-contained.
export async function runEditorCommand(action, payload = {}, definitions = {}, menuFields = {}) {
    const error = (code, message) => { throw Object.assign(new Error(message), {code}); };
    const checkDeadline = () => { if (payload.commandExpiresAt && payload.commandExpiresAt <= Date.now()) error('COMMAND_EXPIRED', 'Command expired before the editor could execute it.'); };
    try {
        checkDeadline();
        if (typeof action !== 'string' || !payload || typeof payload !== 'object') error('INVALID_ARGUMENT', 'Malformed editor command.');
        const vmLike = value => value?.runtime && typeof value.toJSON === 'function';
        const workspaceLike = value => value && typeof value.getAllBlocks === 'function' && !value.isFlyout && !value.isDisposed?.();
        let vm = [window.vm, window.Scratch?.vm, window.scratch?.vm].find(vmLike);
        let library = window.ScratchBlocks || window.Blockly;
        let workspace;
        try { workspace = library?.getMainWorkspace?.() || library?.mainWorkspace; } catch { /* Discovery continues through mounted React components. */ }
        const cache = window.__scratchAgentDiscovery;
        if (cache?.href === location.href && vmLike(cache.vm) && workspaceLike(cache.workspace) && cache.workspace.getParentSvg?.()?.isConnected !== false) ({vm, library, workspace} = cache);
        if (!vm || !library || !workspaceLike(workspace)) {
            const anchors = [document.querySelector('#blocks'), document.querySelector('.blocklySvg'), ...Array.from(document.querySelectorAll('[class*="blocks_blocks"], [class*="blocklyBlockCanvas"]')).slice(0, 20)].filter(Boolean);
            const nodes = [...anchors, ...Array.from(document.querySelectorAll('body *')).slice(0, 1800)];
            const seen = new Set();
            for (const element of nodes) {
                for (const key of Object.keys(element).slice(0, 80)) {
                    if (!/^__react(?:Fiber|InternalInstance)\$/.test(key)) continue;
                    let fiber = element[key];
                    for (let depth = 0; fiber && depth < 80 && !seen.has(fiber); depth++, fiber = fiber.return) {
                        seen.add(fiber);
                        const state = fiber.stateNode;
                        const props = fiber.memoizedProps || fiber.pendingProps;
                        if (vmLike(props?.vm)) vm = props.vm;
                        if (vmLike(state?.props?.vm)) vm = state.props.vm;
                        if (state?.ScratchBlocks?.Xml && workspaceLike(state.workspace)) { library = state.ScratchBlocks; workspace = state.workspace; }
                    }
                }
                if (vm && library && workspaceLike(workspace)) break;
            }
        }
        if (!vm) error('EDITOR_LOADING', 'Editor VM is still loading. Wait for the editor and select Code/Scripts.');
        if (!library || !workspaceLike(workspace)) error('WORKSPACE_NOT_READY', 'Open the Code/Scripts tab and wait for the block workspace.');
        Object.defineProperty(window, '__scratchAgentDiscovery', {value: {href: location.href, vm, library, workspace}, configurable: true, writable: true});
        const target = vm.editingTarget;
        if (!target) error('EDITOR_LOADING', 'The editor has not selected a target yet.');
        if (payload.expectedTargetId && payload.expectedTargetId !== target.id) error('TARGET_CHANGED', 'Selected target changed during approval. Retry and review the new target.');
        const targets = (vm.runtime.targets || []).slice(0, 1000);
        const stage = vm.runtime.getTargetForStage?.() || targets.find(t => t.isStage);
        const name = t => String(t.getName?.() || t.sprite?.name || 'Stage').slice(0, 80);
        const costumes = t => (t?.getCostumes?.() || []).slice(0, 1000).map((c, index) => ({index, id: c.assetId || c.md5, name: String(c.name).slice(0, 80), format: c.dataFormat, rotationCenterX: c.rotationCenterX, rotationCenterY: c.rotationCenterY, thumbnail: {assetId: c.assetId || null, width: c.size?.[0] || null, height: c.size?.[1] || null}}));
        const safeVariables = t => Object.values(t.variables || {}).filter(v => !v.isCloud && v.type !== 'broadcast_msg').slice(0, 200);
        const status = () => ({connected: true, editor: location.hostname === 'turbowarp.org' ? 'TurboWarp' : 'Scratch', projectId: location.pathname.match(/\/projects\/(\d+)/)?.[1] || (location.hostname === 'turbowarp.org' ? location.pathname.match(/^\/(\d+)/)?.[1] : null) || null, currentTarget: name(target), targetId: target.id, sprites: targets.filter(t => !t.isStage && t.isOriginal !== false).map(name), blockCount: workspace.getAllBlocks(false).length, turboMode: Boolean(vm.runtime.turboMode), playbackControl: typeof vm.greenFlag === 'function', turboControl: typeof vm.setTurboMode === 'function'});
        const delayEvents = () => new Promise(resolve => setTimeout(resolve, 0));
        const notify = () => { vm.emitTargetsUpdate?.(); vm.runtime.emitProjectChanged?.(); };
        const variableModels = () => workspace.getAllVariables().filter(v => v.isCloud !== true);
        function findVariable(variableName, type) {
            const model = variableModels().find(v => v.name === variableName && (v.type || '') === type);
            const id = model?.getId?.() || model?.id;
            const vmVariable = target.variables?.[id] || stage?.variables?.[id];
            if (!model || vmVariable?.isCloud) error('VARIABLE_NOT_FOUND', `Create a non-cloud ${type || 'scalar'} named “${variableName}” first.`);
            return {model, id};
        }
        async function createVariable(variableName, type = '') {
            if (typeof variableName !== 'string' || !variableName.trim() || variableName.length > 80) error('INVALID_ARGUMENT', 'Variable name must be 1–80 characters.');
            const existing = variableModels().find(v => v.name === variableName && (v.type || '') === type);
            if (existing) { findVariable(variableName, type); return {created: false, name: variableName, type: type || 'scalar', id: existing.getId?.() || existing.id}; }
            const id = library.utils?.genUid?.() || library.utils?.idGenerator?.genUid?.() || crypto.randomUUID();
            if (typeof target.createVariable !== 'function') error('UNSUPPORTED_API', 'This VM does not expose variable creation.');
            target.createVariable(id, variableName, type, false);
            workspace.createVariable(variableName, type, id);
            await delayEvents(); notify();
            return {created: true, name: variableName, type: type || 'scalar', id};
        }
        const xmlElement = (tag, attrs = {}) => { const node = document.createElementNS('https://developers.google.com/blockly/xml', tag); for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v)); return node; };
        function appendField(parent, fieldName, value, attrs = {}) { const field = xmlElement('field', {name: fieldName, ...attrs}); field.textContent = String(value); parent.append(field); }
        function broadcast(value) {
            const variable = Object.values(stage?.variables || {}).find(v => v.type === 'broadcast_msg' && v.name === value);
            if (!variable) error('BROADCAST_NOT_FOUND', 'Create the named broadcast in the editor first.');
            return variable;
        }
        let nodeCount = 0;
        function blockXml(entry, depth = 0) {
            if (++nodeCount > 200 || depth > 12) error('LIMIT_EXCEEDED', 'Block tree exceeds safe limits.');
            const def = definitions[entry?.opcode];
            if (!def || !library.Blocks?.[entry.opcode]) error('UNSUPPORTED_BLOCK', `Block ${entry?.opcode} is not loaded in this editor. Add Pen/Music manually if needed.`);
            const node = xmlElement('block', {type: entry.opcode});
            if (def.variable || def.list) { const {model, id} = findVariable(entry.variableName || entry.listName, def.list ? 'list' : ''); appendField(node, def.list ? 'LIST' : 'VARIABLE', model.name, {id, variabletype: def.list ? 'list' : ''}); }
            for (const [key, value] of Object.entries(entry.fields || {})) {
                if (!Object.hasOwn(def.fields, key)) error('INVALID_ARGUMENT', 'Unsupported block field.');
                const b = def.broadcast ? broadcast(value) : null;
                appendField(node, key, value, b ? {id: b.id, variabletype: 'broadcast_msg'} : {});
            }
            for (const [key, value] of Object.entries(entry.values || {})) {
                const kind = def.values[key];
                if (!kind) error('INVALID_ARGUMENT', 'Unsupported block input.');
                const input = xmlElement('value', {name: key});
                if (value && typeof value === 'object') input.append(blockXml(value, depth + 1));
                else {
                    if (kind === 'boolean') error('INVALID_ARGUMENT', 'Boolean inputs require boolean reporters.');
                    let shadowType = kind === 'number' ? 'math_number' : kind === 'color' ? 'colour_picker' : kind === 'broadcast' ? 'event_broadcast_menu' : kind === 'text' ? 'text' : kind;
                    const shadow = xmlElement('shadow', {type: shadowType});
                    const b = kind === 'broadcast' ? broadcast(value) : null;
                    appendField(shadow, kind === 'number' ? 'NUM' : kind === 'color' ? 'COLOUR' : kind === 'broadcast' ? 'BROADCAST_OPTION' : kind === 'text' ? 'TEXT' : menuFields[kind], value, b ? {id: b.id, variabletype: 'broadcast_msg'} : {});
                    input.append(shadow);
                }
                node.append(input);
            }
            for (const [key, inputName] of [['substack', 'SUBSTACK'], ['substack2', 'SUBSTACK2']]) if (entry[key]) { const sub = xmlElement('statement', {name: inputName}); sub.append(stackXml(entry[key], depth + 1)); node.append(sub); }
            return node;
        }
        function stackXml(entries, depth = 0) {
            let first, previous;
            for (const entry of entries) { const node = blockXml(entry, depth); if (!first) first = node; if (previous) { const next = xmlElement('next'); next.append(node); previous.append(next); } previous = node; }
            return first;
        }
        async function importScript(blocks) {
            checkDeadline();
            if (!Array.isArray(blocks) || blocks.length < 2 || definitions[blocks[0]?.opcode]?.kind !== 'hat') error('INVALID_ARGUMENT', 'A script requires a hat and at least one statement.');
            const xml = xmlElement('xml'); const stack = stackXml(blocks); stack.setAttribute('x', '48'); stack.setAttribute('y', '48'); xml.append(stack);
            if (typeof library.Xml?.domToWorkspace !== 'function') error('UNSUPPORTED_API', 'Blockly XML import is unavailable.');
            const before = new Set(workspace.getAllBlocks(false).map(b => b.id));
            library.Events?.setGroup(true);
            try { library.Xml.domToWorkspace(xml, workspace); }
            catch (cause) {
                for (const b of workspace.getTopBlocks(false)) if (!before.has(b.id)) b.dispose(false);
                error('IMPORT_FAILED', `Block import was rolled back: ${String(cause.message).slice(0, 160)}`);
            } finally { library.Events?.setGroup(false); }
            await delayEvents();
            const created = workspace.getAllBlocks(false).filter(b => !before.has(b.id));
            return {created: true, blockCount: created.length, blockIds: created.map(b => b.id)};
        }
        if (action === 'get_status') return {ok: true, result: status()};
        if (action === 'idle_snapshot') {
            let hash = 2166136261;
            let budget = 1000;
            const data = JSON.stringify(targets.slice(0, 100).flatMap(t => safeVariables(t).slice(0, 50).map(v => [v.id, budget-- > 0 ? Array.isArray(v.value) ? v.value.slice(0, Math.max(0, Math.min(20, budget))).map(x => { budget--; return String(x).slice(0, 100); }) : String(v.value).slice(0, 100) : '[bounded]'])));
            for (let i = 0; i < Math.min(data.length, 100000); i++) hash = Math.imul(hash ^ data.charCodeAt(i), 16777619);
            return {ok: true, result: {targetId: target.id, blockCount: workspace.getAllBlocks(false).length, fingerprint: hash >>> 0}};
        }
        if (action === 'inspect_workspace') {
            const all = workspace.getAllBlocks(false), max = payload.maxBlocks || 120;
            const blocks = all.slice(0, max).map(b => {
                const fields = Object.fromEntries((b.inputList || []).flatMap(input => (input.fieldRow || []).filter(f => f.name && !f.name.startsWith('_')).map(f => [f.name, String(b.getFieldValue(f.name) ?? '').slice(0, 500)])));
                return {id: b.id, opcode: b.type, parentId: b.getParent?.()?.id || null, nextId: b.getNextBlock?.()?.id || null, children: (b.getChildren?.(false) || []).map(c => c.id).slice(0, 200), topLevel: !b.getParent?.(), shadow: Boolean(b.isShadow?.()), fields};
            });
            return {ok: true, result: {...status(), variables: safeVariables(target).filter(v => v.type === '').map(v => ({id: v.id, name: v.name})), lists: safeVariables(target).filter(v => v.type === 'list').map(v => ({id: v.id, name: v.name, length: v.value?.length || 0})), costumes: costumes(target), backdrops: costumes(stage), sounds: (target.getSounds?.() || []).slice(0, 200).map(s => ({name: s.name, format: s.dataFormat, sampleCount: s.sampleCount})), clones: targets.filter(t => t.isOriginal === false).length, blocks, blockTree: blocks.filter(b => b.topLevel).map(b => ({id: b.id, children: b.children})), selectedBlockIds: [library.getSelected?.()?.id || library.selected?.id].filter(Boolean), total: all.length, truncated: all.length > max}};
        }
        if (['create_variable', 'create_list'].includes(action)) return {ok: true, result: await createVariable(payload.name, payload.type === 'list' || action === 'create_list' ? 'list' : '')};
        if (action === 'build_script') return {ok: true, result: await importScript(payload.blocks)};
        if (action === 'build_physics_script') {
            // The service worker compiles and validates this finite sequence before injection.
            // Preflight XML before creating the helper variable to avoid partial edits on unsupported editors.
            for (const op of ['control_repeat', 'motion_ifonedgebounce', 'sensing_keypressed']) if (!library.Blocks?.[op]) error('UNSUPPORTED_BLOCK', `Physics helper requires ${op}.`);
            const variable = await createVariable('agent velocity y');
            const script = await importScript(payload.blocks);
            return {ok: true, result: {...script, variableId: variable.id, bounded: true, frames: payload.frames || 300, note: 'Regular Scratch blocks; no physics engine. Run only after review.'}};
        }
        if (['move_blocks', 'duplicate_blocks', 'delete_blocks'].includes(action)) {
            const block = workspace.getBlockById(payload.blockId);
            if (!block || block.isShadow?.()) error('BLOCK_NOT_FOUND', 'Choose an existing non-shadow block ID in the selected target.');
            if ((block.getDescendants?.(false) || []).length > (payload.mutationLimit || 200)) error('LIMIT_EXCEEDED', 'Subtree is larger than the configured mutation limit.');
            library.Events?.setGroup(true);
            try {
                if (action === 'delete_blocks') { if (payload.confirm !== true) error('CONFIRMATION_REQUIRED', 'confirm=true is required.'); block.dispose(false); await delayEvents(); return {ok: true, result: {deleted: true, blockId: payload.blockId}}; }
                if (action === 'duplicate_blocks') {
                    const xml = library.Xml.blockToDom(block, true);
                    xml.removeAttribute('id'); for (const node of xml.querySelectorAll('[id]')) if (['block', 'shadow'].includes(node.tagName.toLowerCase())) node.removeAttribute('id');
                    const before = new Set(workspace.getAllBlocks(false).map(b => b.id));
                    try {
                        const clone = library.Xml.domToBlock(xml, workspace);
                        const xy = block.getRelativeToSurfaceXY(); const p = clone.getRelativeToSurfaceXY(); clone.moveBy((payload.x ?? xy.x + 40) - p.x, (payload.y ?? xy.y + 40) - p.y);
                        await delayEvents(); return {ok: true, result: {duplicated: true, blockId: clone.id}};
                    } catch (cause) { for (const b of workspace.getTopBlocks(false)) if (!before.has(b.id)) b.dispose(false); throw cause; }
                }
                if (payload.parentId) {
                    const parent = workspace.getBlockById(payload.parentId);
                    const descendants = new Set((block.getDescendants?.(false) || [block]).map(b => b.id));
                    if (!parent || descendants.has(parent.id)) error('INVALID_CONNECTION', 'Parent is missing or would create a cycle.');
                    const destination = payload.inputName ? parent.getInput(payload.inputName)?.connection : parent.nextConnection;
                    const source = block.outputConnection || block.previousConnection;
                    if (!source || !destination || destination.isConnected?.()) error('INVALID_CONNECTION', 'Destination must be an empty compatible connection.');
                    if (source.checkType_ && !source.checkType_(destination)) error('INVALID_CONNECTION', 'Connection types are incompatible.');
                    const old = source.targetConnection;
                    source.disconnect?.();
                    try { destination.connect(source); } catch (cause) { if (old && !source.isConnected?.()) old.connect(source); throw cause; }
                } else {
                    if (block.getParent?.() && !payload.detach) error('DETACH_REQUIRED', 'Set detach=true before moving an attached subtree.');
                    if (payload.detach) block.unplug(false);
                    const p = block.getRelativeToSurfaceXY(); block.moveBy((payload.x ?? p.x) - p.x, (payload.y ?? p.y) - p.y);
                }
                await delayEvents(); return {ok: true, result: {moved: true, blockId: block.id}};
            } finally { library.Events?.setGroup(false); }
        }
        if (action === 'list_costumes') return {ok: true, result: {targetId: payload.stage ? stage.id : target.id, costumes: costumes(payload.stage ? stage : target)}};
        if (['create_costume', 'add_backdrop'].includes(action)) {
            const destination = action === 'add_backdrop' ? stage : target;
            const storage = vm.runtime.storage;
            if (!storage?.createAsset || typeof vm.addCostume !== 'function') error('UNSUPPORTED_API', 'VM local costume APIs are unavailable.');
            let bytes, format;
            if (payload.dataUrl) { const [, mime, base64] = /^data:image\/(png|svg\+xml);base64,([\w+/=]+)$/.exec(payload.dataUrl) || []; if (!base64) error('INVALID_MEDIA', 'Only base64 PNG/SVG data URLs are accepted.'); bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0)); format = mime === 'png' ? 'png' : 'svg'; }
            else { bytes = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"></svg>'); format = 'svg'; }
            if (bytes.length > 5 * 1024 * 1024) error('MEDIA_TOO_LARGE', 'Image exceeds 5 MB.');
            if (format === 'png') {
                let bitmap;
                try { bitmap = await createImageBitmap(new Blob([bytes], {type: 'image/png'})); }
                catch { error('INVALID_MEDIA', 'PNG bytes cannot be decoded. Export a valid PNG and retry.'); }
                const valid = bitmap.width >= 1 && bitmap.height >= 1 && bitmap.width <= 4096 && bitmap.height <= 4096;
                bitmap.close();
                if (!valid) error('INVALID_MEDIA', 'Decoded PNG dimensions exceed 4096 pixels.');
            } else {
                const xml = new DOMParser().parseFromString(new TextDecoder().decode(bytes), 'image/svg+xml');
                if (xml.querySelector('parsererror') || xml.documentElement.localName !== 'svg' || xml.documentElement.namespaceURI !== 'http://www.w3.org/2000/svg') error('INVALID_MEDIA', 'SVG XML is malformed or missing its SVG namespace.');
                const allowed = new Set(['svg', 'g', 'defs', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'tspan', 'title', 'desc', 'linearGradient', 'radialGradient', 'stop', 'clipPath', 'mask', 'pattern', 'symbol', 'metadata']);
                const elements = Array.from(xml.querySelectorAll('*'));
                if (elements.length > 10000) error('LIMIT_EXCEEDED', 'SVG has too many elements.');
                for (const element of elements) {
                    if (element.namespaceURI !== 'http://www.w3.org/2000/svg' || !allowed.has(element.localName)) error('UNSAFE_SVG', 'SVG must contain only supported static vector shapes.');
                    for (const attribute of element.attributes) {
                        if (attribute.name === 'xmlns' && attribute.value === 'http://www.w3.org/2000/svg') continue;
                        // DOMParser decodes numeric entities before these checks, closing CSS/entity URL escapes.
                        if (/^(?:on|href$|src$|style$)/i.test(attribute.localName) || /\\|url\s*\(|(?:https?|file|data|javascript):/i.test(attribute.value)) error('UNSAFE_SVG', 'SVG attribute contains active or external content.');
                    }
                }
            }
            const type = format === 'svg' ? storage.AssetType.ImageVector : storage.AssetType.ImageBitmap;
            checkDeadline();
            const asset = storage.createAsset(type, format, bytes, null, true);
            if (!asset?.assetId) error('MEDIA_IMPORT_FAILED', 'Local storage could not create an image asset.');
            const costume = {name: payload.name.trim(), asset, assetId: asset.assetId, dataFormat: format, md5: `${asset.assetId}.${format}`, bitmapResolution: 1, rotationCenterX: payload.centerX ?? 0, rotationCenterY: payload.centerY ?? 0};
            await vm.addCostume(costume.md5, costume, destination.id); notify();
            return {ok: true, result: {created: true, targetId: destination.id, costume: costumes(destination).at(-1)}};
        }
        if (['set_costume', 'rename_costume', 'delete_costume', 'set_backdrop'].includes(action)) {
            const destination = action === 'set_backdrop' ? stage : target;
            if (!destination.getCostumes?.()[payload.index]) error('COSTUME_NOT_FOUND', 'Costume index does not exist. List costumes first.');
            if (action === 'delete_costume') { if (payload.confirm !== true || destination.getCostumes().length <= 1) error('DELETE_GUARD', 'confirm=true is required and the last costume cannot be deleted.'); vm.deleteCostume(payload.index); }
            else if (action === 'rename_costume') vm.renameCostume(payload.index, payload.name.trim());
            else { destination.setCostume(payload.index); notify(); }
            return {ok: true, result: {updated: true, costumes: costumes(destination)}};
        }
        if (action === 'get_runtime_state') {
            let budget = 2000;
            const valueText = value => { if (budget-- <= 0) return '[bounded]'; return String(value).slice(0, 500); };
            return {ok: true, result: {targets: targets.slice(0, 100).map(t => ({id: t.id, name: name(t), x: t.x, y: t.y, direction: t.direction, size: t.size, visible: t.visible, costume: t.currentCostume, variables: safeVariables(t).slice(0, 100).map(v => ({id: v.id, name: String(v.name).slice(0, 80), type: v.type || 'scalar', value: Array.isArray(v.value) ? v.value.slice(0, Math.max(0, Math.min(50, budget))).map(valueText) : valueText(v.value), truncated: budget <= 0 || (Array.isArray(v.value) && v.value.length > 50)}))})), limits: {maxTargets: 100, maxVariablesPerTarget: 100, maxListItems: 50, maxValues: 2000}}};
        }
        if (action === 'start_project') { vm.greenFlag(); return {ok: true, result: {started: true}}; }
        if (action === 'stop_project') { vm.stopAll(); return {ok: true, result: {stopped: true}}; }
        if (action === 'set_turbo_mode') { if (typeof payload.enabled !== 'boolean' || typeof vm.setTurboMode !== 'function') error('UNSUPPORTED_API', 'A boolean enabled value and VM turbo API are required.'); vm.setTurboMode(payload.enabled); return {ok: true, result: {turboMode: Boolean(vm.runtime.turboMode)}}; }
        if (action === 'reset_runtime') { if (payload.confirm !== true) error('CONFIRMATION_REQUIRED', 'confirm=true required.'); vm.stopAll(); vm.runtime.ioDevices?.clock?.resetProjectTimer(); vm.setTurboMode?.(false); return {ok: true, result: {reset: true, scope: 'scripts, clones, timer and turbo; project variables and transforms retained'}}; }
        if (action === 'capture_diagnostic') {
            if (payload.confirm !== true) error('CONFIRMATION_REQUIRED', 'Explicit diagnostic approval required.');
            const source = vm.runtime.renderer?.canvas || vm.renderer?.canvas;
            if (!source || source.width > 4096 || source.height > 4096) error('DIAGNOSTIC_UNAVAILABLE', 'A bounded local stage canvas is unavailable.');
            const canvas = document.createElement('canvas'); canvas.width = Math.min(source.width, 960); canvas.height = Math.min(source.height, 720);
            const context = canvas.getContext('2d');
            if (payload.redact !== false) { context.fillStyle = '#151c21'; context.fillRect(0, 0, canvas.width, canvas.height); context.fillStyle = '#d4e5df'; context.font = '16px sans-serif'; context.fillText('Stage redacted — Scratch Agent diagnostic', 16, 32); }
            else { vm.runtime.renderer?.draw?.(); context.drawImage(source, 0, 0, canvas.width, canvas.height); }
            return {ok: true, result: {dataUrl: canvas.toDataURL('image/png'), redacted: payload.redact !== false}};
        }
        error('UNKNOWN_ACTION', 'The editor action is not supported.');
    } catch (cause) { return {ok: false, error: {code: cause.code || 'EDITOR_ERROR', message: String(cause.message || 'VM operation failed. Reload the editor and retry.').slice(0, 600)}}; }
}
