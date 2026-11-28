(() => {
    let pending = null;
    async function showApproval(message) {
        if (pending) return {approved: false};
        const previousFocus = document.activeElement;
        const host = document.createElement('div');
        host.id = 'scratch-agent-approval';
        const shadow = host.attachShadow({mode: 'closed'});
        const style = document.createElement('style');
        style.textContent = `:host{all:initial}.panel{position:fixed;z-index:2147483647;right:20px;bottom:20px;width:min(440px,calc(100vw - 40px));box-sizing:border-box;padding:20px;color:#eef4f1;background:#15201c;border:1px solid #708f80;border-radius:12px;box-shadow:0 20px 80px #000a;font:14px/1.5 system-ui,sans-serif}.panel:focus{outline:none}h2{font-size:18px;margin:0 0 12px}pre{white-space:pre-wrap;overflow-wrap:anywhere;max-height:220px;overflow:auto;font:13px/1.5 monospace}button{min-height:44px;padding:8px 12px;border-radius:6px;border:1px solid #8ba397;background:#23352c;color:#fff;font:600 13px system-ui;cursor:pointer}button:focus-visible,input:focus-visible{outline:3px solid #b4f4d0;outline-offset:3px}.allow{background:#b4f4d0;color:#0c2115}.actions{display:flex;justify-content:flex-end;gap:8px;margin:16px 0}label{display:flex;align-items:center;gap:8px}footer{font-size:12px;color:#b7c5be}.backdrop{position:fixed;inset:0;background:#0004;z-index:2147483646}@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}`;
        const panel = document.createElement('section'); panel.className = 'panel'; panel.tabIndex = -1;
        panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true'); panel.setAttribute('aria-labelledby', 'approval-title'); panel.setAttribute('aria-describedby', 'approval-copy');
        panel.innerHTML = '<h2 id="approval-title">Review agent operation</h2><pre id="approval-copy"></pre><label class="session"><input type="checkbox">Approve this tool for this target temporarily</label><div class="actions"><button class="deny" type="button">Deny</button><button class="allow" type="button">Allow once</button></div><footer>(c) reserved vortex studios</footer>';
        panel.querySelector('pre').textContent = String(message.description || 'Review requested local operation.').slice(0, 2000);
        const session = panel.querySelector('input');
        panel.querySelector('.session').hidden = !message.allowSession;
        session.disabled = !message.allowSession;
        session.addEventListener('change', () => { panel.querySelector('.allow').textContent = session.checked ? `Allow for ${message.sessionTTL}s` : 'Allow once'; });
        const backdrop = document.createElement('div'); backdrop.className = 'backdrop';
        // Make background inert and restore the exact previous inert values on every exit path.
        const siblings = Array.from(document.body.children).map(node => [node, node.inert]);
        for (const [node] of siblings) node.inert = true;
        shadow.append(style, backdrop, panel); document.body.append(host);
        globalThis.scratchSpring?.(panel, 18);
        return new Promise(resolve => {
            let finished = false;
            const finish = approved => {
                if (finished) return; finished = true;
                clearTimeout(timer); window.removeEventListener('pagehide', deny); document.removeEventListener('keydown', keyboard, true);
                host.remove(); for (const [node, wasInert] of siblings) if (node.isConnected) node.inert = wasInert;
                if (previousFocus?.isConnected) previousFocus.focus?.({preventScroll: true});
                pending = null; resolve({approved, session: approved && message.allowSession && session.checked});
            };
            const deny = () => finish(false);
            function keyboard(event) {
                if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); finish(false); }
                if (event.key === 'Tab') {
                    const focusable = [session, panel.querySelector('.deny'), panel.querySelector('.allow')].filter(node => !node.disabled);
                    const index = focusable.indexOf(shadow.activeElement);
                    event.preventDefault(); event.stopImmediatePropagation(); focusable[(index + (event.shiftKey ? -1 : 1) + focusable.length) % focusable.length].focus();
                }
            }
            pending = {id: message.requestId, deny};
            const timer = setTimeout(deny, Math.max(0, Math.min(120000, message.expiresAt - Date.now())));
            panel.querySelector('.deny').addEventListener('click', deny);
            panel.querySelector('.allow').addEventListener('click', () => finish(true));
            window.addEventListener('pagehide', deny, {once: true}); document.addEventListener('keydown', keyboard, true);
            panel.querySelector('.deny').focus();
        });
    }
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
        if (sender.id !== chrome.runtime.id) return false;
        if (message?.type === 'SCRATCH_AGENT_CANCEL_APPROVAL') { if (pending?.id === message.requestId) pending.deny(); sendResponse({ok: true}); return false; }
        if (message?.type !== 'SCRATCH_AGENT_APPROVAL_REQUEST') return false;
        void showApproval(message).then(sendResponse).catch(() => sendResponse({approved: false}));
        return true;
    });
})();
