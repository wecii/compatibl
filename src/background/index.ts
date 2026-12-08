import type { BgPush, BgRequest, BgResponse, JobStatus, StateInfo } from '../shared/messages';
import type { ResumeParseAI } from '../shared/schemas';
import { AnalysisManager } from './analysis';
import { HostError, NativeClient } from './native';
import * as store from './store';
import { addApplicationComment, deleteApplicationComment, setApplied, setStage, updateApplicationComment } from './applications';
import { setFlag } from './flags';
import { interviewPrep, recruiterMessage, tailorDocument } from './tailor';
import { dailyTick, listSources, setSourceDeps, runSources, scrapeProgress, setSourceDaily } from './sources';
import { generateInterviewGuide } from './interview-guide';
import { autoImproveSkip } from './auto-improve';
import { answerQuestions, draftAnswers } from './forms';
import { queryJobs } from '../jobs/filter';
import { activeModel } from '../shared/settings';

const native = new NativeClient();
/** key → tabs interested in status pushes. */
const subscribers = new Map<string, Set<number>>();

const push = (tabId: number, msg: BgPush) => chrome.tabs.sendMessage(tabId, msg).catch(() => { /* tab gone */ });
const autoRunning = new Set<string>();
/** Fresh analysis finished → maybe run "Improve CV" automatically (setting + score threshold), reporting progress to the tabs that watch the job. */
async function maybeAutoImprove(key: string, status: Extract<JobStatus, { state: 'done' }>) {
  if (autoRunning.has(key)) return;
  const send = (state: Extract<BgPush, { kind: 'tailor' }>['state']) => { for (const t of subscribers.get(key) ?? []) void push(t, { kind: 'tailor', key, doc: 'cv', state }); };
  try {
    const [settings, docs] = await Promise.all([store.getSettings(), store.getDocs()]);
    const skip = autoImproveSkip(settings, status, docs.baseCv);
    if (skip) { if (skip.notify) { console.warn(`[auto-improve] ${key}: ${skip.reason}`); send({ state: 'error', message: skip.reason }); } return; }
    autoRunning.add(key);
    send({ state: 'running' });
    try { send({ state: 'done', outcome: await tailorDocument(native, key, 'cv') }); }
    catch (e) { const message = (e as Error).message ?? String(e); console.warn(`[auto-improve] ${key} failed: ${message}`); send({ state: 'error', message }); }
    finally { autoRunning.delete(key); }
  } catch (e) { console.warn(`[auto-improve] ${key}: ${(e as Error).message ?? e}`); send({ state: 'error', message: `Auto Improve CV failed: ${(e as Error).message ?? e}` }); }
}
const manager = new AnalysisManager(native, async () => ({ settings: await store.getSettings(), profile: await store.getProfile() }), (key, status) => {
  for (const t of subscribers.get(key) ?? []) void push(t, { kind: 'status', key, status });
  if (status.state === 'done' && !status.cached) void maybeAutoImprove(key, status);
}, (key, steps) => {
  for (const t of subscribers.get(key) ?? []) void push(t, { kind: 'convo', key, steps });
});
setSourceDeps({
  enqueue: (key, input, reqId) => manager.enqueue(key, input, 5, false, reqId),
  isKnown: async (url) => { const [settings, prof] = await Promise.all([store.getSettings(), store.getProfile()]); return !!prof && !!(await store.findAliasResolved({ jobId: '', url, applyUrl: url, title: null, company: null }, settings, prof)); },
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
    case 'getActiveProfile': {
      const list = await store.listProfiles(); return ok(list.find((p) => p.active)?.name ?? null);
    }
    case 'saveSettings': {
      const settings = await store.saveSettings(req.settings);
      const prof = await store.getProfile();
      broadcastSettings(settings, prof?.version ?? null);
      return ok(settings);
    }
    case 'getProfile': return ok((await store.getProfile())?.profile ?? null);
    case 'listProfiles': return ok(await store.listProfiles());
    case 'selectProfile': {
      await store.selectProfile(req.id); const prof = await store.getProfile();
      broadcastSettings(await store.getSettings(), prof?.version ?? null); return ok(prof?.version ?? null);
    }
    case 'getActiveProfileId': return ok((await store.getProfile())?.version ?? null);
    case 'createProfile': {
      const rec = await store.createProfile(req.name, req.profile); const settings = await store.getSettings();
      broadcastSettings(settings, rec.id); return ok(rec);
    }
    case 'deleteProfile': {
      await store.deleteProfile(req.id); const prof = await store.getProfile();
      broadcastSettings(await store.getSettings(), prof?.version ?? null); return ok(prof?.version ?? null);
    }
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
      const all = prof ? await store.listAnalyzed(settings, prof) : [];
      return ok(req.query ? queryJobs(all, req.query) : all);
    }
    case 'createManualJob': {
      const prof = await store.getProfile(); const job = await store.createManualJob({ ...req, profileId: prof?.version ?? 'default' });
      if (req.stage) await setStage(job.id, req.stage, prof?.version ?? 'default');
      return ok(job);
    }
    case 'setApplied': {
      const prof = await store.getProfile(); const rec = await setApplied(req.key, req.applied, prof?.version ?? 'default');
      chrome.tabs.query({}, (tabs) => { for (const t of tabs) if (t.id != null) void push(t.id, { kind: 'applied', key: req.key, applied: req.applied, stage: null }); });
      return ok(rec);
    }
    case 'setStage': {
      const prof = await store.getProfile(); const rec = await setStage(req.key, req.stage, prof?.version ?? 'default');
      chrome.tabs.query({}, (tabs) => { for (const t of tabs) if (t.id != null) void push(t.id, { kind: 'applied', key: req.key, applied: true, stage: req.stage }); });
      return ok(rec);
    }
    case 'addApplicationComment': { const prof = await store.getProfile(); return ok(await addApplicationComment(req.key, req.text, prof?.version ?? 'default')); }
    case 'updateApplicationComment': { const prof = await store.getProfile(); return ok(await updateApplicationComment(req.key, req.commentId, req.text, prof?.version ?? 'default')); }
    case 'deleteApplicationComment': { const prof = await store.getProfile(); return ok(await deleteApplicationComment(req.key, req.commentId, prof?.version ?? 'default')); }
    case 'setFlag': { const prof = await store.getProfile(); const r = await setFlag(req.key, req.flag, req.value, prof?.version ?? 'default'); await manager.refresh(req.key); return ok(r); }
    case 'openJobs': await chrome.tabs.create({ url: chrome.runtime.getURL('jobs.html') }); return ok(true);
    case 'getDocs': return ok(await store.getDocs());
    case 'saveDocs': return ok(await store.saveDocs(req.docs));
    case 'getProfileDocs': return ok(await store.getProfileDocs(req.id));
    case 'saveProfileDocs': return ok(await store.saveProfileDocs(req.id, req.docs));
    case 'tailor': return ok(await tailorDocument(native, req.key, req.doc));
    case 'listSources': return ok(await listSources());
    case 'runSources': void runSources(req.ids); return ok(true);
    case 'setSourceDaily': await setSourceDaily(req.id, req.daily); return ok(true);
    case 'scrapeProgress': await scrapeProgress(req.id, req.collected, req.total, req.found); return ok(true);
    case 'interviewGuide': return ok(await generateInterviewGuide(native, req.key, 'invited', req.interviewer));
    case 'interviewPrep': return ok(await interviewPrep(native, req.key));
    case 'recruiterMessage': return ok(await recruiterMessage(native, req.key, req.note));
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
const CONTENT_ALLOWED = new Set<BgRequest['kind']>(['getState', 'getActiveProfile', 'lookup', 'analyze', 'cancel', 'openOptions', 'getConvo', 'setApplied', 'setStage', 'setFlag', 'openJobs', 'tailor', 'recruiterMessage', 'interviewPrep', 'interviewGuide', 'scrapeProgress', 'formAnswers', 'saveAnswer']);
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

// Daily scan: a 15-minute alarm (plus browser start) checks whether today's scan already ran.
chrome.alarms.create('sources-daily', { periodInMinutes: 15 });
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'sources-daily') void dailyTick(); });
chrome.runtime.onStartup.addListener(() => void dailyTick());
