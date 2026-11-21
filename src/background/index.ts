import type { BgPush, BgRequest, BgResponse, JobStatus, StateInfo } from '../shared/messages';
import type { ResumeParseAI } from '../shared/schemas';
import { AnalysisManager } from './analysis';
import { HostError, NativeClient } from './native';
import * as store from './store';
import { setApplied } from './applications';
import { setFlag } from './flags';
import { tailorDocument } from './tailor';
import { answerQuestions, draftAnswers } from './forms';
import { activeModel } from '../shared/settings';

const native = new NativeClient();
/** key → tabs interested in status pushes. */
const subscribers = new Map<string, Set<number>>();

const push = (tabId: number, msg: BgPush) => chrome.tabs.sendMessage(tabId, msg).catch(() => { /* tab gone */ });
const manager = new AnalysisManager(native, async () => ({ settings: await store.getSettings(), profile: await store.getProfile() }), (key, status) => {
  for (const t of subscribers.get(key) ?? []) void push(t, { kind: 'status', key, status });
}, (key, steps) => {
  for (const t of subscribers.get(key) ?? []) void push(t, { kind: 'convo', key, steps });
});
chrome.tabs.onRemoved.addListener((id) => { for (const s of subscribers.values()) s.delete(id); });

const ok = <T,>(data: T): BgResponse<T> => ({ ok: true, data });
const fail = (e: unknown): BgResponse => e instanceof HostError ? { ok: false, error: { code: e.code, message: e.message } } : { ok: false, error: { code: 'INTERNAL', message: (e as Error).message ?? String(e) } };

async function handle(req: BgRequest, tabId: number | undefined, tab?: { url?: string; title?: string }): Promise<BgResponse> {
  switch (req.kind) {
    case 'getState': {
      const [settings, prof] = await Promise.all([store.getSettings(), store.getProfile()]);
      return ok<StateInfo>({ settings, hasProfile: !!prof, profileVersion: prof?.version ?? null, host: { connected: native.connected, error: native.lastError } });
    }
    case 'saveSettings': {
      const settings = await store.saveSettings(req.settings);
      const prof = await store.getProfile();
      broadcastSettings(settings, prof?.version ?? null);
      return ok(settings);
    }
    case 'getProfile': return ok((await store.getProfile())?.profile ?? null);
    case 'saveProfile': {
      const { version } = await store.saveProfile(req.profile);
      broadcastSettings(await store.getSettings(), version);
      return ok({ version });
    }
    case 'parseResume': {
      const s = await store.getSettings();
      if (!s.acknowledgedPrivacy) return { ok: false, error: { code: 'PRIVACY_NOT_ACKNOWLEDGED', message: 'Acknowledge the privacy notice first.' } };
      const r = await native.request<'parseResume'>({ type: 'parseResume', provider: s.provider, model: activeModel(s), text: req.text });
      return ok<ResumeParseAI>(r.result);
    }
    case 'discoverProviders': return ok((await native.request<'discover'>({ type: 'discover' }, 20_000)).providers);
    case 'pingHost': return ok(await native.request<'pong'>({ type: 'ping' }, 10_000));
    case 'openOptions': await chrome.runtime.openOptionsPage(); return ok(true);
    case 'clearCache': await store.clearAll(); return ok(true);
    case 'lookup': {
      const out: Record<string, JobStatus> = {};
      await Promise.all(req.jobs.map(async (j) => { sub(j.key, tabId); out[j.key] = await manager.lookup(j.key, j.input); }));
      return ok(out);
    }
    case 'analyze': sub(req.key, tabId); manager.enqueue(req.key, req.input, req.priority, !!req.force, `${tabId ?? 0}:${req.key}:${Date.now()}`); return ok(true);
    case 'listJobs': {
      const [settings, prof] = await Promise.all([store.getSettings(), store.getProfile()]);
      return ok(prof ? await store.listAnalyzed(settings, prof) : []);
    }
    case 'setApplied': {
      const rec = await setApplied(req.key, req.applied);
      chrome.tabs.query({}, (tabs) => { for (const t of tabs) if (t.id != null) void push(t.id, { kind: 'applied', key: req.key, applied: req.applied }); });
      return ok(rec);
    }
    case 'setFlag': { const r = await setFlag(req.key, req.flag, req.value); await manager.refresh(req.key); return ok(r); }
    case 'openJobs': await chrome.tabs.create({ url: chrome.runtime.getURL('jobs.html') }); return ok(true);
    case 'getDocs': return ok(await store.getDocs());
    case 'saveDocs': return ok(await store.saveDocs(req.docs));
    case 'tailor': return ok(await tailorDocument(native, req.key, req.doc));
    case 'getForm': return ok(await store.getForm());
    case 'saveForm': return ok(await store.saveForm(req.form));
    case 'formAnswers': return ok(await answerQuestions(native, req.questions, tab ?? {}));
    case 'draftAnswers': return ok(await draftAnswers(native));
    case 'saveAnswer': return ok(await store.addAnswer(req.question, req.answer, 'ai'));
    case 'getConvo': return ok(await manager.getConvo(req.key));
    case 'cancel': manager.cancel(req.key); return ok(true);
  }
}
const sub = (key: string, tabId?: number) => { if (tabId != null) (subscribers.get(key) ?? subscribers.set(key, new Set()).get(key)!).add(tabId); };
function broadcastSettings(settings: Awaited<ReturnType<typeof store.getSettings>>, profileVersion: string | null) {
  chrome.tabs.query({}, (tabs) => { for (const t of tabs) if (t.id != null) void push(t.id, { kind: 'settings', settings, profileVersion }); });
}

/** Content scripts (sender.url is the web page) may only use page-facing requests; profile/settings/resume/cache stay extension-page only. */
const CONTENT_ALLOWED = new Set<BgRequest['kind']>(['getState', 'lookup', 'analyze', 'cancel', 'openOptions', 'getConvo', 'setApplied', 'setFlag', 'openJobs', 'tailor', 'formAnswers', 'saveAnswer']);
chrome.runtime.onMessage.addListener((msg: BgRequest, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || (!sender.url?.startsWith(chrome.runtime.getURL('')) && !CONTENT_ALLOWED.has(msg?.kind))) { sendResponse({ ok: false, error: { code: 'BAD_REQUEST', message: 'not permitted' } }); return false; }
  handle(msg, sender.tab?.id, { url: sender.tab?.url, title: sender.tab?.title }).then(sendResponse, (e) => sendResponse(fail(e)));
  return true; // async response
});
chrome.runtime.onInstalled.addListener((d) => { if (d.reason === 'install') void chrome.runtime.openOptionsPage(); });
// Toolbar click: run the (generic-capable) content script on the current page via activeTab — no broad host permissions needed.
chrome.action.onClicked.addListener((tab) => {
  if (tab.id == null || !/^https?:/.test(tab.url ?? '')) return void chrome.tabs.create({ url: chrome.runtime.getURL('jobs.html') });
  chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] }).catch(() => chrome.runtime.openOptionsPage());
});
