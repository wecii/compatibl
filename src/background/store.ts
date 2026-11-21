import { JOB_SCHEMA_VERSION, MATCH_CONFIG_VERSION, MATCH_SCHEMA_VERSION } from '../shared/constants';
import { sha256Hex, stableStringify } from '../shared/hash';
import type { JobMatchResult, MatchAnalysis, NormalizedJob, UserProfile, Weights } from '../shared/schemas';
import { JobMatchResultSchema, NormalizedJobSchema, UserProfileSchema } from '../shared/schemas';
import { DEFAULT_SETTINGS, type Settings } from '../shared/settings';
import { computeMatch } from '../shared/matching';
import type { AnalyzedRow } from '../shared/messages';
import { getApplications } from './applications';
import { profileVersionOf } from '../shared/hash';

const DB_NAME = 'jobmatch';
const STORES = ['jobs', 'analyses', 'matches'] as const;
type StoreName = (typeof STORES)[number];

let dbp: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  dbp ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const d = req.result;
      for (const s of STORES) {
        const os = d.createObjectStore(s, { keyPath: 'key' });
        os.createIndex('jobId', 'jobId');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}
const wrap = <T,>(r: IDBRequest<T>) => new Promise<T>((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
async function tx<T>(store: StoreName, mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  return wrap(f(d.transaction(store, mode).objectStore(store)));
}

// ---- keys ----
export const jobKey = (jobId: string, contentHash: string) => `${jobId}|${contentHash}|s${JOB_SCHEMA_VERSION}`;
export const analysisKey = (jobId: string, contentHash: string, profileVersion: string) => `${jobKey(jobId, contentHash)}|p${profileVersion}|a${MATCH_SCHEMA_VERSION}`;
export async function weightsHash(w: Weights): Promise<string> { return (await sha256Hex(stableStringify(w))).slice(0, 8); }
export const matchKey = (aKey: string, wHash: string) => `${aKey}|c${MATCH_CONFIG_VERSION}|w${wHash}`;

// ---- jobs ----
interface JobRec { key: string; jobId: string; savedAt: string; job: NormalizedJob }
export async function getJob(jobId: string, contentHash: string): Promise<NormalizedJob | null> {
  const rec = (await tx('jobs', 'readonly', (s) => s.get(jobKey(jobId, contentHash)))) as JobRec | undefined;
  const p = rec && NormalizedJobSchema.safeParse(rec.job);
  return p?.success ? p.data : null;
}
export async function putJob(job: NormalizedJob): Promise<void> {
  const rec: JobRec = { key: jobKey(job.id, job.source.contentHash), jobId: job.id, savedAt: new Date().toISOString(), job };
  await tx('jobs', 'readwrite', (s) => s.put(rec));
}
/** Latest cached normalized job for a listing card (no description → can't hash-match). */
export async function getLatestJob(jobId: string): Promise<NormalizedJob | null> {
  const recs = (await tx('jobs', 'readonly', (s) => s.index('jobId').getAll(jobId))) as JobRec[];
  recs.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  for (const r of recs) { const p = NormalizedJobSchema.safeParse(r.job); if (p.success) return p.data; }
  return null;
}

// ---- analyses (raw AI assessment; reusable when only weights change) ----
interface AnalysisRec { key: string; jobId: string; profileVersion: string; analysis: MatchAnalysis }
export async function getAnalysis(key: string): Promise<MatchAnalysis | null> {
  return ((await tx('analyses', 'readonly', (s) => s.get(key))) as AnalysisRec | undefined)?.analysis ?? null;
}
export async function putAnalysis(key: string, jobId: string, profileVersion: string, analysis: MatchAnalysis) {
  await tx('analyses', 'readwrite', (s) => s.put({ key, jobId, profileVersion, analysis } satisfies AnalysisRec));
}

// ---- matches ----
interface MatchRec { key: string; jobId: string; profileVersion: string; weightsHash: string; savedAt: string; result: JobMatchResult }
export async function getMatch(key: string): Promise<JobMatchResult | null> {
  const rec = (await tx('matches', 'readonly', (s) => s.get(key))) as MatchRec | undefined;
  const p = rec && JobMatchResultSchema.safeParse(rec.result);
  return p?.success ? p.data : null;
}
export async function putMatch(key: string, wHash: string, result: JobMatchResult) {
  await tx('matches', 'readwrite', (s) => s.put({ key, jobId: result.jobId, profileVersion: result.profileVersion, weightsHash: wHash, savedAt: new Date().toISOString(), result } satisfies MatchRec));
}
/** Latest valid result for a job under the current profile/config (listing-card lookup). */
export async function getLatestMatch(jobId: string, profileVersion: string, wHash: string): Promise<JobMatchResult | null> {
  const recs = (await tx('matches', 'readonly', (s) => s.index('jobId').getAll(jobId))) as MatchRec[];
  const ok = recs.filter((r) => r.profileVersion === profileVersion && r.weightsHash === wHash && r.key.includes(`|c${MATCH_CONFIG_VERSION}|`) && r.key.includes(`|a${MATCH_SCHEMA_VERSION}|`));
  ok.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  return ok[0]?.result ?? null;
}
/** Drop analyses/matches that belong to profile versions other than the current one. */
export async function pruneOtherProfiles(current: string) {
  const d = await db();
  for (const s of ['analyses', 'matches'] as const) {
    await new Promise<void>((res, rej) => {
      const t = d.transaction(s, 'readwrite'); const cur = t.objectStore(s).openCursor();
      cur.onsuccess = () => { const c = cur.result; if (!c) return; if ((c.value as { profileVersion: string }).profileVersion !== current) c.delete(); c.continue(); };
      t.oncomplete = () => res(); t.onerror = () => rej(t.error);
    });
  }
}
export async function clearAll() { for (const s of STORES) await tx(s, 'readwrite', (os) => os.clear()); }

// ---- settings / profile (chrome.storage.local) ----
export async function getSettings(): Promise<Settings> {
  const { settings } = (await chrome.storage.local.get('settings')) as { settings?: Partial<Settings> };
  const merged = { ...DEFAULT_SETTINGS, ...(settings ?? {}), weights: { ...DEFAULT_SETTINGS.weights, ...(settings?.weights ?? {}) } };
  if (!merged.model) merged.model = DEFAULT_SETTINGS.model; // earlier versions stored null; haiku is the Claude default now
  return merged;
}
export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = { ...(await getSettings()), ...patch };
  next.concurrency = Math.max(1, Math.min(4, Math.round(next.concurrency || 2)));
  await chrome.storage.local.set({ settings: next });
  return next;
}
export async function getProfile(): Promise<{ profile: UserProfile; version: string } | null> {
  const { profile } = await chrome.storage.local.get('profile');
  if (!profile) return null;
  const p = UserProfileSchema.safeParse(profile);
  return p.success ? { profile: p.data, version: await profileVersionOf(p.data) } : null;
}
export async function saveProfile(raw: unknown): Promise<{ profile: UserProfile; version: string }> {
  const profile = UserProfileSchema.parse(raw);
  await chrome.storage.local.set({ profile });
  const version = await profileVersionOf(profile);
  await pruneOtherProfiles(version);
  return { profile, version };
}

/** Resolve a stored match record to {job, result}, recomputing the (deterministic) score if weights/config changed since it was saved. */
async function resolveRec(r: MatchRec, settings: Settings, prof: { profile: UserProfile; version: string }, wh: string): Promise<{ job: NormalizedJob; result: JobMatchResult } | null> {
  const aKey = r.key.split(`|c${MATCH_CONFIG_VERSION}|`)[0]; // `${jobKey}|p…|a…`
  const jobRec = (await tx('jobs', 'readonly', (s) => s.get(aKey.split('|p')[0]))) as JobRec | undefined;
  const job = jobRec && NormalizedJobSchema.safeParse(jobRec.job);
  if (!job?.success) return null;
  let result = r.result;
  if (r.weightsHash !== wh || r.result.configVersion !== MATCH_CONFIG_VERSION) {
    const an = await getAnalysis(aKey);
    if (an) result = computeMatch(job.data, prof.profile, an, { weights: settings.weights, profileVersion: prof.version, now: new Date(r.result.analyzedAt) });
  }
  return { job: job.data, result };
}
const currentRecs = (recs: MatchRec[], version: string) => recs.filter((r) => r.profileVersion === version && r.key.includes(`|a${MATCH_SCHEMA_VERSION}|`));

/** Latest analysis of a job for the current profile (any weights → recomputed). Used for listing cards, which have no content hash. */
export async function getLatestResolved(jobId: string, settings: Settings, prof: { profile: UserProfile; version: string }): Promise<{ job: NormalizedJob; result: JobMatchResult } | null> {
  const recs = currentRecs((await tx('matches', 'readonly', (s) => s.index('jobId').getAll(jobId))) as MatchRec[], prof.version).sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  const wh = await weightsHash(settings.weights);
  for (const r of recs) { const x = await resolveRec(r, settings, prof, wh); if (x) return x; }
  return null;
}

/** All analyzed jobs for the CURRENT profile, newest analysis first (scores always reflect the current weights). */
export async function listAnalyzed(settings: Settings, prof: { profile: UserProfile; version: string }): Promise<AnalyzedRow[]> {
  const wh = await weightsHash(settings.weights);
  const latest = new Map<string, MatchRec>();
  for (const r of currentRecs((await tx('matches', 'readonly', (s) => s.getAll())) as MatchRec[], prof.version)) {
    const cur = latest.get(r.jobId); if (!cur || r.savedAt > cur.savedAt) latest.set(r.jobId, r);
  }
  const apps = await getApplications();
  const rows: AnalyzedRow[] = [];
  for (const r of latest.values()) {
    const x = await resolveRec(r, settings, prof, wh); if (!x) continue;
    const app = apps[r.jobId];
    rows.push({ jobId: r.jobId, job: x.job, result: x.result, analyzedAt: r.savedAt, applied: !!app?.applied, appliedAt: app?.appliedAt ?? null });
  }
  return rows.sort((a, b) => b.analyzedAt.localeCompare(a.analyzedAt));
}
