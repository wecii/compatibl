import type { BgPush, BgRequest, BgResponse } from '../shared/messages';
import { Controller } from './controller';
import { pickAdapter } from './adapters';
import { generic } from './adapters/generic';
import { hasEnoughContent } from '../shared/normalize';
import type { ExtractedJob } from '../shared/sources';
import { FormAssistant } from './forms/assistant';

declare global { interface Window { __jobmatchLoaded?: boolean } }

if (!window.__jobmatchLoaded) {
  window.__jobmatchLoaded = true;
  // sendMessage can throw synchronously (e.g. "Extension context invalidated" after the extension was reloaded/updated), not just reject,
  // so wrap in an async function and always resolve to a BgResponse.
  const send = async <T,>(req: BgRequest): Promise<BgResponse<T>> => {
    try { return (await chrome.runtime.sendMessage(req)) as BgResponse<T>; }
    catch (e) { return { ok: false, error: { code: 'INTERNAL', message: (e as Error)?.message ?? String(e) } }; }
  };
  const openSettings = () => { void send({ kind: 'getState' }).then(() => send({ kind: 'openOptions' })); };
  const isTop = window.top === window;
  const enabled = () => send<{ settings: { enabled: boolean } }>({ kind: 'getState' }).then((r) => !r.ok || r.data.settings.enabled);
  // Application forms often live in iframes (e.g. an embedded Greenhouse form), so every frame runs the form assistant; only the top frame shows job badges / panel.
  const bootForms = () => new FormAssistant({ doc: document, getUrl: () => new URL(location.href), send, openSettings, enabled }).start();
  if (isTop) {
    const c = new Controller({ doc: document, getUrl: () => new URL(location.href), send, fetchPage: async (u) => { const r = await fetch(u, { credentials: 'same-origin', headers: { Accept: 'text/html' } }); return r.ok ? r.text() : null; }, openSettings });
    chrome.runtime.onMessage.addListener((m: BgPush) => { if (m?.kind === 'status' || m?.kind === 'settings' || m?.kind === 'convo' || m?.kind === 'applied' || m?.kind === 'tailor') c.onPush(m); });
    chrome.runtime.onMessage.addListener((m: BgPush, _s, reply) => {
      if (m?.kind === 'extractJob') { void extractJob().then(reply); return true; }
      if (m?.kind !== 'scrape') return false;
      c.scrape(m).then(reply, (e) => reply({ found: 0, queued: 0, message: String((e as Error)?.message ?? e) }));
      return true;
    });
    const boot = () => { void c.start().catch((e) => console.error('[jobmatch] start failed', e)); bootForms(); };
    if (document.body) boot(); else document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else if (document.body) bootForms(); else document.addEventListener('DOMContentLoaded', bootForms, { once: true });
}

/** Reads the job posting of THIS page (job-board page opened by a scan): site adapter first, generic (JSON-LD / headings) as fallback; waits for client-side rendering. */
async function extractJob(): Promise<ExtractedJob | null> {
  const end = Date.now() + 20_000;
  while (Date.now() < end) {
    const url = new URL(location.href);
    for (const a of [pickAdapter(url), generic]) {
      try { const d = a.extractDetail(document, url); if (d && hasEnoughContent(d.input)) return { key: d.key, input: d.input }; } catch { /* adapters must not throw */ }
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  return null;
}
