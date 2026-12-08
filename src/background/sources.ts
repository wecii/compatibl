import type { BgPush } from '../shared/messages';
import { hasEnoughContent } from '../shared/normalize';
import type { JobExtractionInput } from '../shared/schemas';
import { SOURCES, type ExtractedJob, type ScrapeSummary, type SourceDef, type SourceInfo, type SourceRun } from '../shared/sources';

const RUNS = 'sourceRuns', DAILY = 'sourceDaily', LAST_AUTO = 'sourcesLastAuto';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const get = async <T,>(k: string, d: T): Promise<T> => ((await chrome.storage.local.get(k))[k] as T | undefined) ?? d;

export async function listSources(): Promise<SourceInfo[]> {
  const [runs, daily] = await Promise.all([get<Record<string, SourceRun>>(RUNS, {}), get<Record<string, boolean>>(DAILY, {})]);
  return SOURCES.map((s) => ({ ...s, run: runs[s.id] ?? null, daily: daily[s.id] ?? true }));
}
export async function setSourceDaily(id: string, value: boolean) { await chrome.storage.local.set({ [DAILY]: { ...(await get<Record<string, boolean>>(DAILY, {})), [id]: value } }); }
async function patchRun(id: string, p: Partial<SourceRun>, init?: SourceRun) {
  const runs = await get<Record<string, SourceRun>>(RUNS, {});
  const cur = init ?? runs[id]; if (!cur) return;
  await chrome.storage.local.set({ [RUNS]: { ...runs, [id]: { ...cur, ...p } } });
}
/** Progress from the scan tab's content script (also resets the service-worker idle timer). */
export async function scrapeProgress(id: string, collected: number, total: number, found: number) { await patchRun(id, { collected, total, found }); }

/** Wired by index.ts: queue an extracted job for analysis / tell whether a job URL was analyzed before. */
export interface SourceDeps { enqueue(key: string, input: JobExtractionInput, reqId: string): void; isKnown(url: string): Promise<boolean> }
let deps: SourceDeps | null = null;
export const setSourceDeps = (d: SourceDeps) => { deps = d; };

let running = false;
export const isScanning = () => running;

async function waitComplete(tabId: number, ms: number) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const t = await chrome.tabs.get(tabId).catch(() => null); if (!t) throw new Error('scan tab was closed'); if (t.status === 'complete') return; await sleep(500); }
}

/** Calendar day (YYYY-MM-DD) of an instant in a time zone. */
export const dayIn = (d: Date, timeZone: string) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

/** Opens one job page in its own tab, lets the content script read it, closes the tab. */
async function readJobPage(url: string): Promise<ExtractedJob | null> {
  let tabId: number | undefined;
  try {
    const tab = await chrome.tabs.create({ url, active: false }); tabId = tab.id!;
    await waitComplete(tabId, 45_000);
    for (let i = 0; i < 8; i++) {
      try { const r = (await chrome.tabs.sendMessage(tabId, { kind: 'extractJob' } satisfies BgPush)) as ExtractedJob | null; return r ?? null; }
      catch { await sleep(1000); }
    }
    return null;
  } catch { return null; } finally { if (tabId != null) void chrome.tabs.remove(tabId).catch(() => {}); }
}

/** Start (UTC instant) of the calendar day containing `now` in a time zone. */
export function startOfDay(now: Date, timeZone: string): Date {
  const wall = (d: Date) => Date.parse(new Intl.DateTimeFormat('sv-SE', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(d).replace(' ', 'T') + 'Z');
  const base = Date.parse(`${dayIn(now, timeZone)}T00:00:00Z`); let t = base;
  for (let i = 0; i < 2; i++) t = base - (wall(new Date(t)) - t); // base = wanted wall-clock midnight; subtract the zone offset at that instant
  return new Date(t);
}

interface ApiJob { id: number; title: string; company: string | null; location: string | null; url: string; detail_url: string; role: string | null; level: string | null; work_mode: string | null; first_seen_at: string; source: string; employment_type?: string | null; description?: string | null; description_available?: boolean }
const WORK: Record<string, JobExtractionInput['workModel']> = { Remote: 'remote', Hybrid: 'hybrid', 'On-site': 'onsite' };

/** Job from the API (+ its description when the API has one) as analysis input. */
function apiInput(j: ApiJob, description: string): JobExtractionInput {
  return { platform: 'berlin-jobs', url: j.url, jobKey: String(j.id), title: j.title, company: j.company, location: j.location, workModel: (j.work_mode && WORK[j.work_mode]) || null,
    employmentType: j.employment_type ?? null, seniority: j.level && j.level !== 'Not specified' ? j.level : null, salaryText: null, applyUrl: j.url, description, compensation: null };
}

/** API flow (https://…/agents.md): jobs first seen today → skip those analyzed before → description from the API, else from the job's own page → queue for analysis. */
async function scanApi(def: SourceDef): Promise<void> {
  const api = def.api!;
  const getJson = async <T,>(url: string): Promise<T> => { const r = await fetch(url, { headers: { Accept: 'application/json' } }); if (!r.ok) throw new Error(`${new URL(url).pathname} returned HTTP ${r.status}`); return (await r.json()) as T; };
  const status = await getJson<{ updated_at: string; stale?: boolean }>(`${api.baseUrl}/status`);
  const since = startOfDay(new Date(), api.dayTimeZone);
  const skip = (def.skipTitles ?? []).map((t) => t.toLowerCase());
  const jobs: ApiJob[] = []; let cursor: string | null = null;
  for (let page = 0; page < 10; page++) {
    const qs = new URLSearchParams({ since: since.toISOString(), ...(api.query ?? {}), ...(cursor ? { cursor } : {}) });
    const r = await getJson<{ jobs: ApiJob[]; next_cursor: string | null }>(`${api.baseUrl}/jobs?${qs}`);
    jobs.push(...r.jobs); cursor = r.next_cursor; if (!cursor) break;
  }
  const items = jobs.filter((j) => /^https:\/\//.test(j.url) && Date.parse(j.first_seen_at) >= since.getTime() && !skip.some((t) => j.title.toLowerCase().includes(t))).slice(0, def.maxJobs ?? 40);
  await patchRun(def.id, { found: items.length, total: items.length });
  let queued = 0, known = 0, unreadable = 0, n = 0, fromPage = 0;
  for (const j of items) {
    n++;
    if (deps && (await deps.isKnown(j.url))) known++;
    else {
      let input: JobExtractionInput | null = null; let key = `berlin-jobs:${j.id}`;
      try {
        const d = await getJson<ApiJob>(j.detail_url);
        if (d.description_available && d.description) { const x = apiInput({ ...j, ...d }, d.description); if (hasEnoughContent(x)) input = x; }
      } catch { /* fall back to the page */ }
      if (!input) { // no description in the API: read the posting itself (job-board page in a background tab)
        const page = await readJobPage(j.url);
        if (page) { key = page.key; input = { ...page.input, title: page.input.title ?? j.title, company: page.input.company ?? j.company, location: page.input.location ?? j.location }; fromPage++; }
      }
      if (input && deps) { deps.enqueue(key, input, `src:${def.id}:${Date.now()}:${n}`); queued++; } else unreadable++;
    }
    await patchRun(def.id, { collected: n, queued });
  }
  const parts = [`${items.length} first seen since ${dayIn(since, api.dayTimeZone)} (${api.dayTimeZone})`, known ? `${known} already analyzed` : '', fromPage ? `${fromPage} read from the job page` : '', unreadable ? `${unreadable} unreadable (skipped)` : '', status.stale ? 'site data may be out of date' : ''].filter(Boolean);
  await patchRun(def.id, { state: 'done', finishedAt: new Date().toISOString(), found: items.length, collected: items.length, queued, message: parts.join(' · ') });
}

async function scanOne(def: SourceDef): Promise<void> {
  const now = new Date().toISOString();
  await patchRun(def.id, {}, { state: 'running', startedAt: now, finishedAt: null, found: 0, collected: 0, total: 0, queued: 0, message: null });
  if (def.api) {
    try { await scanApi(def); } catch (e) { await patchRun(def.id, { state: 'error', finishedAt: new Date().toISOString(), message: (e as Error).message ?? String(e) }); }
    return;
  }
  let tabId: number | undefined;
  try {
    const tab = await chrome.tabs.create({ url: def.url, active: false });
    tabId = tab.id!;
    await waitComplete(tabId, 60_000);
    await sleep(2500);
    const msg: BgPush = { kind: 'scrape', id: def.id, maxJobs: def.maxJobs ?? 40, scrollPasses: def.scrollPasses ?? 6, skipTitles: def.skipTitles ?? [] };
    let summary: ScrapeSummary | null = null; let lastErr = '';
    for (let i = 0; i < 12 && !summary; i++) { // the content script may still be booting
      try { summary = (await chrome.tabs.sendMessage(tabId, msg)) as ScrapeSummary; } catch (e) { lastErr = (e as Error).message; await sleep(1000); }
    }
    if (!summary) throw new Error(`the page did not respond (${lastErr}). Is the extension enabled for this site?`);
    await patchRun(def.id, { state: 'done', finishedAt: new Date().toISOString(), found: summary.found, queued: summary.queued, message: summary.message });
  } catch (e) {
    await patchRun(def.id, { state: 'error', finishedAt: new Date().toISOString(), message: (e as Error).message ?? String(e) });
  } finally { if (tabId != null) void chrome.tabs.remove(tabId).catch(() => {}); }
}

/** Scans the given sources (all when ids is empty) one after the other; jobs found go to the normal analysis queue. */
export async function runSources(ids?: string[]): Promise<void> {
  if (running) return;
  running = true;
  try { for (const def of SOURCES.filter((s) => !ids?.length || ids.includes(s.id))) await scanOne(def); }
  finally { running = false; }
}

/** Automatic scan: once per local day of the source's schedule time zone, from its `hour` on (checked every few minutes while the browser runs). */
export async function dailyTick(now = new Date()): Promise<void> {
  if (running) return;
  const [daily, last] = await Promise.all([get<Record<string, boolean>>(DAILY, {}), get<Record<string, string>>(LAST_AUTO, {})]);
  const due: string[] = [];
  for (const s of SOURCES) {
    if (!(daily[s.id] ?? true)) continue;
    const tz = s.schedule?.timeZone ?? 'Europe/Istanbul'; const hour = s.schedule?.hour ?? 21;
    const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(now));
    const day = dayIn(now, tz);
    if (h >= hour && last[s.id] !== day) { due.push(s.id); last[s.id] = day; }
  }
  if (!due.length) return;
  await chrome.storage.local.set({ [LAST_AUTO]: last });
  await runSources(due);
}
