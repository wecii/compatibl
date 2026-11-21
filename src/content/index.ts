import type { BgPush, BgRequest, BgResponse } from '../shared/messages';
import { Controller } from './controller';
import { FormAssistant } from './forms/assistant';

declare global { interface Window { __jobmatchLoaded?: boolean } }

if (!window.__jobmatchLoaded) {
  window.__jobmatchLoaded = true;
  const send = <T,>(req: BgRequest) =>
    chrome.runtime.sendMessage(req).catch((e: Error): BgResponse<T> => ({ ok: false, error: { code: 'INTERNAL', message: e.message } })) as Promise<BgResponse<T>>;
  const openSettings = () => void chrome.runtime.sendMessage({ kind: 'getState' }).then(() => chrome.runtime.sendMessage({ kind: 'openOptions' }));
  const isTop = window.top === window;
  const enabled = () => send<{ settings: { enabled: boolean } }>({ kind: 'getState' }).then((r) => !r.ok || r.data.settings.enabled);
  // Application forms often live in iframes (e.g. an embedded Greenhouse form), so every frame runs the form assistant; only the top frame shows job badges / panel.
  const bootForms = () => new FormAssistant({ doc: document, getUrl: () => new URL(location.href), send, openSettings, enabled }).start();
  if (isTop) {
    const c = new Controller({ doc: document, getUrl: () => new URL(location.href), send, fetchPage: async (u) => { const r = await fetch(u, { credentials: 'same-origin', headers: { Accept: 'text/html' } }); return r.ok ? r.text() : null; }, openSettings });
    chrome.runtime.onMessage.addListener((m: BgPush) => { if (m?.kind === 'status' || m?.kind === 'settings' || m?.kind === 'convo' || m?.kind === 'applied') c.onPush(m); });
    const boot = () => { void c.start().catch((e) => console.error('[jobmatch] start failed', e)); bootForms(); };
    if (document.body) boot(); else document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else if (document.body) bootForms(); else document.addEventListener('DOMContentLoaded', bootForms, { once: true });
}
