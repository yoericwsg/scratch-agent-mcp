function showApproval(description) {
    return new Promise(resolve => {
        const previousFocus = document.activeElement;
        const host = document.createElement('div');
        const shadow = host.attachShadow({mode: 'closed'});
        const style = document.createElement('style');
        style.textContent = `
            :host { all: initial; }
            .panel { position: fixed; z-index: 2147483647; right: 22px; bottom: 22px; width: min(390px, calc(100vw - 32px)); box-sizing: border-box; color: #eef3f5; background: linear-gradient(145deg,#20282d,#101518 68%); border: 1px solid #536167; border-radius: 14px; box-shadow: 0 18px 60px #000b, inset 0 1px #ffffff22; font: 14px/1.5 Inter, ui-sans-serif, system-ui, sans-serif; overflow: hidden; }
            .top { display:flex; align-items:center; gap:10px; padding: 14px 16px 12px; border-bottom:1px solid #ffffff12; }
            .mark { width:26px;height:26px;display:grid;place-items:center;border-radius:8px;color:#aef2d0;background:linear-gradient(145deg,#273c37,#17231f);border:1px solid #41665b;font-weight:800; }
            .eyebrow { color:#98aaa9; font-size:10px; letter-spacing:.16em; text-transform:uppercase; }
            .title { margin-left:auto; color:#aef2d0; font-size:11px; letter-spacing:.08em; text-transform:uppercase; }
            p { margin:14px 16px 18px; color:#f1f5f6; }
            .actions { display:flex; justify-content:flex-end; gap:8px; padding:0 16px 16px; }
            button { min-height:40px; padding:0 14px; border:1px solid #536167; border-radius:8px; color:#dbe4e7; background:#1a2226; font:600 12px Inter,ui-sans-serif,system-ui,sans-serif; cursor:pointer; }
            button:focus-visible { outline:2px solid #aef2d0; outline-offset:2px; }
            .allow { color:#08140f; background:linear-gradient(#bff7dc,#7bd5ad); border-color:#91e0bb; }
        `;
        const panel = document.createElement('section');
        panel.className = 'panel';
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-modal', 'true');
        panel.setAttribute('aria-label', 'Review requested Scratch edit');
        panel.setAttribute('aria-describedby', 'approval-copy');
        panel.innerHTML = '<div class="top"><span class="mark" aria-hidden="true">S</span><span class="eyebrow">Scratch Agent Link</span><span class="title">Review edit</span></div><p id="approval-copy"></p><div class="actions"><button class="deny" type="button">Deny</button><button class="allow" type="button">Allow once</button></div>';
        panel.querySelector('p').textContent = description;
        const finish = approved => {
            host.remove();
            if (previousFocus?.isConnected && typeof previousFocus.focus === 'function') {
                previousFocus.focus({preventScroll: true});
            }
            resolve(approved);
        };
        panel.querySelector('.deny').addEventListener('click', () => finish(false));
        panel.querySelector('.allow').addEventListener('click', () => finish(true));
        host.addEventListener('keydown', event => {
            if (event.key === 'Escape') finish(false);
            if (event.key === 'Tab') {
                const deny = panel.querySelector('.deny');
                const allow = panel.querySelector('.allow');
                if (event.shiftKey && shadow.activeElement === deny) {
                    event.preventDefault();
                    allow.focus();
                } else if (!event.shiftKey && shadow.activeElement === allow) {
                    event.preventDefault();
                    deny.focus();
                }
            }
        });
        shadow.append(style, panel);
        (document.body || document.documentElement).append(host);
        panel.querySelector('.deny').focus();
    });
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== 'SCRATCH_AGENT_APPROVAL_REQUEST') return false;
    showApproval(String(message.description || 'Allow this one-time workspace edit?'))
        .then(approved => sendResponse({approved}))
        .catch(() => sendResponse({approved: false}));
    return true;
});
