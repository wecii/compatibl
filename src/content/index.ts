import type { BgPush, BgRequest, BgResponse } from '../shared/messages';
import { Controller } from './controller';

declare global { interface Window { __jobmatchLoaded?: boolean } }

if (!window.__jobmatchLoaded && window.top === window) {
  window.__jobmatchLoaded = true;
  const send = <T,>(req: BgRequest) =>
    chrome.runtime.sendMessage(req).catch((e: Error): BgResponse<T> => ({ ok: false, error: { code: 'INTERNAL', message: e.message } })) as Promise<BgResponse<T>>;
  const c = new Controller({ doc: document, getUrl: () => new URL(location.href), send, fetchPage: async (u) => { const r = await fetch(u, { credentials: 'same-origin', headers: { Accept: 'text/html' } }); return r.ok ? r.text() : null; }, openSettings: () => void chrome.runtime.sendMessage({ kind: 'getState' }).then(() => chrome.runtime.sendMessage({ kind: 'openOptions' })) });
  chrome.runtime.onMessage.addListener((m: BgPush) => { if (m?.kind === 'status' || m?.kind === 'settings' || m?.kind === 'convo' || m?.kind === 'applied') c.onPush(m); });
  const boot = () => void c.start().catch((e) => console.error('[jobmatch] start failed', e));
  if (document.body) boot(); else document.addEventListener('DOMContentLoaded', boot, { once: true });
}
