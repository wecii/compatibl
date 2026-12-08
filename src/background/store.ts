import { JOB_SCHEMA_VERSION, MATCH_CONFIG_VERSION, MATCH_SCHEMA_VERSION } from '../shared/constants';
import { sha256Hex, stableStringify } from '../shared/hash';
import type { ApplicationDocs, JobMatchResult, MatchAnalysis, NormalizedJob, UserProfile, Weights } from '../shared/schemas';
import { FormDataSchema, type FormData, type AnswerEntry } from '../shared/forms';
import { ApplicationDocsSchema, JobMatchResultSchema, NormalizedJobSchema, UserProfileSchema } from '../shared/schemas';
import { DEFAULT_SETTINGS, type Settings } from '../shared/settings';
import { computeMatch } from '../shared/matching';
import type { AnalyzedRow, ProfileSummary } from '../shared/messages';
import { getApplications, stageOf } from './applications';
import { getRecruiterMessages } from './recruiter-messages';
import { getInterviewPreps } from './interview-prep';
import { getGuideRecords } from './guide-records';
import { getStoredFlags } from './flags';
import { applyFlags, languageBlockers, makeFlags } from '../shared/flags';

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
export async function getLatestMatch(jobId: string, _profileVersion: string, wHash: string): Promise<JobMatchResult | null> {
  const recs = (await tx('matches', 'readonly', (s) => s.index('jobId').getAll(jobId))) as MatchRec[];
  const ok = recs.filter((r) => r.profileVersion === _profileVersion && r.weightsHash === wHash && r.key.includes(`|c${MATCH_CONFIG_VERSION}|`) && r.key.includes(`|a${MATCH_SCHEMA_VERSION}|`));
  ok.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  return ok[0]?.result ?? null;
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
/** One profile per installation: editing the CV never invalidates stored analyses; new analyses always use the latest profile. */
export const SINGLE_PROFILE = 'current';
interface ProfileRec { id: string; name: string; profile: UserProfile }
async function profilesState(): Promise<{ profiles: ProfileRec[]; activeId: string }> {
  const data = await chrome.storage.local.get(['profiles', 'activeProfileId', 'profile', 'docs']);
  let profiles = Array.isArray(data.profiles) ? data.profiles.filter((x: any) => x && typeof x.id === 'string' && UserProfileSchema.safeParse(x.profile).success) as ProfileRec[] : [];
  let activeId = typeof data.activeProfileId === 'string' ? data.activeProfileId : '';
  if (!profiles.length && data.profile && UserProfileSchema.safeParse(data.profile).success) {
    profiles = [{ id: 'default', name: 'Default profile', profile: UserProfileSchema.parse(data.profile) }]; activeId = 'default';
    await chrome.storage.local.set({ profiles, activeProfileId: activeId });
  }
  if (!profiles.length) {
    const rec = { id: 'default', name: 'My profile', profile: UserProfileSchema.parse({}) };
    profiles = [rec]; activeId = rec.id;
    await chrome.storage.local.set({ profiles, activeProfileId: activeId, ...(data.docs ? { profileDocs: { default: data.docs } } : {}) });
  } else if (!data.activeProfileId) {
    activeId = profiles[0].id;
    await chrome.storage.local.set({ activeProfileId: activeId });
  }
  if (!profiles.some((p) => p.id === activeId)) activeId = profiles[0]?.id ?? '';
  return { profiles, activeId };
}
export async function listProfiles(): Promise<ProfileSummary[]> {
  const { profiles, activeId } = await profilesState();
  return profiles.map((p) => ({ ...p, active: p.id === activeId }));
}
export async function selectProfile(id: string) {
  const { profiles } = await profilesState(); if (!profiles.some((p) => p.id === id)) throw new Error('Profile not found.');
  await chrome.storage.local.set({ activeProfileId: id });
}
export async function createProfile(name: string, raw: unknown) {
  const { profiles } = await profilesState(); const profile = UserProfileSchema.parse(raw);
  const rec = { id: `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`, name: name.trim().slice(0, 80) || 'New profile', profile };
  await chrome.storage.local.set({ profiles: [...profiles, rec], activeProfileId: rec.id });
  return rec;
}
export async function deleteProfile(id: string) {
  const { profiles, activeId } = await profilesState(); if (profiles.length < 2) throw new Error('Keep at least one profile.');
  const next = profiles.filter((p) => p.id !== id); const selected = activeId === id ? next[0].id : activeId;
  await chrome.storage.local.set({ profiles: next, activeProfileId: selected });
}
export async function getProfile(): Promise<{ profile: UserProfile; version: string } | null> {
  const { profiles, activeId } = await profilesState(); const rec = profiles.find((p) => p.id === activeId);
  return rec ? { profile: rec.profile, version: rec.id } : null;
}
export async function saveProfile(raw: unknown): Promise<{ profile: UserProfile; version: string }> {
  const profile = UserProfileSchema.parse(raw); const { profiles, activeId } = await profilesState();
  if (!activeId) { const rec = await createProfile('My profile', profile); return { profile: rec.profile, version: rec.id }; }
  await chrome.storage.local.set({ profiles: profiles.map((p) => p.id === activeId ? { ...p, profile } : p) });
  return { profile, version: activeId };
}

// ---- source documents (CV text, cover-letter template, notes, rules) ----
export async function getDocs(): Promise<ApplicationDocs> {
  const { activeId } = await profilesState();
  return getProfileDocs(activeId);
}
export async function getProfileDocs(id: string): Promise<ApplicationDocs> {
  const { profileDocs, docs } = await chrome.storage.local.get(['profileDocs', 'docs']) as { profileDocs?: Record<string, unknown>; docs?: unknown };
  const selectedDocs = profileDocs?.[id] ?? (id === 'default' ? docs : undefined);
  const p = ApplicationDocsSchema.safeParse(selectedDocs ?? {});
  return p.success ? p.data : ApplicationDocsSchema.parse({});
}
export async function saveDocs(raw: unknown): Promise<ApplicationDocs> {
  const { activeId } = await profilesState(); return saveProfileDocs(activeId, raw);
}
export async function saveProfileDocs(id: string, raw: unknown): Promise<ApplicationDocs> {
  const docs = ApplicationDocsSchema.parse(raw);
  const { profileDocs = {} } = await chrome.storage.local.get('profileDocs') as { profileDocs?: Record<string, ApplicationDocs> };
  await chrome.storage.local.set({ profileDocs: { ...profileDocs, [id]: docs } });
  return docs;
}

// ---- application-form data (applicant details + answer bank) ----
export async function getForm(): Promise<FormData> {
  const { form } = await chrome.storage.local.get('form');
  const p = FormDataSchema.safeParse(form ?? {});
  return p.success ? p.data : FormDataSchema.parse({});
}
export async function saveForm(raw: unknown): Promise<FormData> {
  const form = FormDataSchema.parse(raw);
  await chrome.storage.local.set({ form });
  return form;
}
const qKey = (q: string) => q.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** Append an answer; a previous AI draft for the same question is replaced, a hand-written (user) answer is never overwritten. */
export async function addAnswer(question: string, answer: string, source: AnswerEntry['source']): Promise<AnswerEntry> {
  const form = await getForm();
  const existing = form.answers.find((a) => a.source === 'ai' && qKey(a.question) === qKey(question));
  const entry: AnswerEntry = { id: existing?.id ?? `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, question: question.slice(0, 500), answer: answer.slice(0, 5000), source };
  await saveForm({ ...form, answers: [...form.answers.filter((a) => a.id !== entry.id), entry] });
  return entry;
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
const currentRecs = (recs: MatchRec[], version: string) => recs.filter((r) => {
  const current = r.profileVersion === version;
  // Old releases used the literal "current" profile version for the single saved profile.
  const legacyDefault = version === 'default' && r.profileVersion === 'current';
  return (current || legacyDefault) && r.key.includes(`|a${MATCH_SCHEMA_VERSION}|`);
});

/** Remembered alias hits (job key seen on a page → job id it was analyzed under), so cards without apply URL / full text resolve like the detail view did. */
export async function getAliasTarget(key: string): Promise<string | null> {
  const { aliases } = (await chrome.storage.local.get('aliases')) as { aliases?: Record<string, string> };
  return aliases?.[key] ?? null;
}
export async function putAlias(key: string, target: string) {
  if (key === target) return;
  const { aliases } = (await chrome.storage.local.get('aliases')) as { aliases?: Record<string, string> };
  if (aliases?.[key] === target) return;
  await chrome.storage.local.set({ aliases: { ...(aliases ?? {}), [key]: target } });
}

/** Latest analysis of a job for the current profile (any weights → recomputed). Used for listing cards, which have no content hash. */
export async function getLatestResolved(jobId: string, settings: Settings, prof: { profile: UserProfile; version: string }): Promise<{ job: NormalizedJob; result: JobMatchResult } | null> {
  const recs = currentRecs((await tx('matches', 'readonly', (s) => s.index('jobId').getAll(jobId))) as MatchRec[], prof.version).sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  const wh = await weightsHash(settings.weights);
  for (const r of recs) { const x = await resolveRec(r, settings, prof, wh); if (x) return x; }
  return null;
}

const normUrl = (u: string | null | undefined) => { if (!u) return ''; try { const x = new URL(u); return `${x.hostname.replace(/^www\./, '')}${x.pathname.replace(/\/+$/, '')}`.toLowerCase(); } catch { return ''; } };
const normText = (s: string | null | undefined) => (s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * Alias lookup: the same posting analyzed under a different job id (e.g. the LinkedIn listing vs. the external
 * company apply page). Matches by job/apply URL, else by normalized title + company.
 */
export async function findAliasResolved(
  hint: { jobId: string; url: string | null; applyUrl: string | null; title: string | null; company: string | null },
  settings: Settings, prof: { profile: UserProfile; version: string },
): Promise<{ job: NormalizedJob; result: JobMatchResult } | null> {
  const urls = new Set([normUrl(hint.url), normUrl(hint.applyUrl)].filter(Boolean));
  const title = normText(hint.title); const company = normText(hint.company);
  if (!urls.size && !(title && company)) return null;
  const wh = await weightsHash(settings.weights);
  const latest = new Map<string, MatchRec>();
  for (const r of currentRecs((await tx('matches', 'readonly', (s) => s.getAll())) as MatchRec[], prof.version)) {
    if (r.jobId === hint.jobId) continue;
    const cur = latest.get(r.jobId); if (!cur || r.savedAt > cur.savedAt) latest.set(r.jobId, r);
  }
  const byUrl: MatchRec[] = []; const byTitle: MatchRec[] = [];
  for (const r of [...latest.values()].sort((a, b) => b.savedAt.localeCompare(a.savedAt))) {
    const aKey = r.key.split(`|c${MATCH_CONFIG_VERSION}|`)[0];
    const jr = (await tx('jobs', 'readonly', (s) => s.get(aKey.split('|p')[0]))) as JobRec | undefined;
    const p = jr && NormalizedJobSchema.safeParse(jr.job); if (!p?.success) continue;
    const j = p.data;
    if (urls.has(normUrl(j.source.url)) || urls.has(normUrl(j.source.applyUrl))) byUrl.push(r);
    else if (title && company && normText(j.metadata.title) === title && normText(j.metadata.company) === company) byTitle.push(r);
  }
  for (const r of [...byUrl, ...byTitle]) { const x = await resolveRec(r, settings, prof, wh); if (x) return x; }
  return null;
}

/** All analyzed jobs for the CURRENT profile, newest analysis first (scores always reflect the current weights). */
export async function listAnalyzed(settings: Settings, prof: { profile: UserProfile; version: string }): Promise<AnalyzedRow[]> {
  const wh = await weightsHash(settings.weights);
  const latest = new Map<string, MatchRec>();
  for (const r of currentRecs((await tx('matches', 'readonly', (s) => s.getAll())) as MatchRec[], prof.version)) {
    const cur = latest.get(r.jobId); if (!cur || r.savedAt > cur.savedAt) latest.set(r.jobId, r);
  }
  const apps = await getApplications(prof.version); const savedMsgs = await getRecruiterMessages(prof.version); const savedPreps = await getInterviewPreps(prof.version); const guides = await getGuideRecords(prof.version); const stored = await getStoredFlags(prof.version);
  const rows: AnalyzedRow[] = [];
  for (const r of latest.values()) {
    const x = await resolveRec(r, settings, prof, wh); if (!x) continue;
    const app = apps[r.jobId];
    const flags = makeFlags(languageBlockers(x.job, prof.profile), stored[r.jobId]);
    rows.push({ jobId: r.jobId, job: x.job, result: applyFlags(x.result, flags), analyzedAt: r.savedAt, applied: !!app?.applied, appliedAt: app?.appliedAt ?? null, stage: stageOf(app), stageAt: stageOf(app) ? app?.stageAt ?? null : null, comments: app?.comments ?? [], interviewPrep: savedPreps[r.jobId] ?? null, interviewGuide: guides[r.jobId] ?? null, flags, recruiterMessage: savedMsgs[r.jobId] ?? null });
  }
  const { manualJobs = [] } = await chrome.storage.local.get('manualJobs') as { manualJobs?: { job: NormalizedJob; stage: import('../shared/stages').AppStage | null; createdAt: string; profileId?: string }[] };
  for (const item of manualJobs.filter((x) => (x.profileId ?? 'default') === prof.version)) {
    const job = item.job;
    const analyzedAt = item.createdAt;
    const result: JobMatchResult = { schemaVersion: MATCH_SCHEMA_VERSION, jobId: job.id, profileVersion: prof.version, configVersion: MATCH_CONFIG_VERSION, overallScore: null, rawScore: null, capped: false, confidence: 0, label: 'insufficient', categories: { technical: null, experience: null, responsibilities: null, location: null, language: null }, weightsUsed: settings.weights, matchedRequirements: [], missingRequirements: [], partialMatches: [], insufficientInfo: [], improvements: [], hardConstraintViolations: [], strengths: [], concerns: [], explanation: 'Manually added job; no match analysis has been run.', outcomes: [], analyzedAt };
    const app = apps[job.id];
    rows.push({ jobId: job.id, job, result, analyzedAt, applied: !!app?.applied, appliedAt: app?.appliedAt ?? null, stage: stageOf(app) ?? item.stage, stageAt: app?.stageAt ?? analyzedAt, comments: app?.comments ?? [], interviewPrep: savedPreps[job.id] ?? null, interviewGuide: guides[job.id] ?? null, flags: makeFlags(languageBlockers(job, prof.profile), stored[job.id]), recruiterMessage: savedMsgs[job.id] ?? null });
  }
  return rows.sort((a, b) => b.analyzedAt.localeCompare(a.analyzedAt));
}

export async function createManualJob(input: { title: string; company: string; description: string; salary: string; stage: import('../shared/stages').AppStage | null; profileId?: string }): Promise<NormalizedJob> {
  const title = input.title.trim().slice(0, 300), company = input.company.trim().slice(0, 200), description = input.description.trim().slice(0, 20_000), salaryText = input.salary.trim().slice(0, 200);
  if (!title || !company || !description) throw new Error('Title, company and description are required');
  const id = `manual:${crypto.randomUUID()}`, now = new Date().toISOString();
  const amount = salaryText.match(/[\d,.]+/)?.[0].replace(/,/g, '');
  const value = amount ? Number(amount) : null;
  const currency = salaryText.match(/\b(USD|EUR|GBP|TRY|CAD|AUD|CHF|JPY)\b|[$€£₺]/i)?.[0] ?? null;
  const job: NormalizedJob = { schemaVersion: JOB_SCHEMA_VERSION, id, source: { platform: 'Manual', url: `https://manual.local/jobs/${id.slice(7)}`, extractedAt: now, contentHash: await sha256Hex(`${title}|${company}|${description}`), applyUrl: null }, metadata: { title, company, descriptionLanguage: null, seniority: null, employmentType: null }, location: { country: null, city: null, workModel: 'unknown', remoteRestrictions: [] }, requirements: { mustHave: [], niceToHave: [], languages: [], experience: [] }, responsibilities: [], compensation: { minimum: value, maximum: value, currency, period: null }, confidence: 1, fieldOrigin: { title: 'structured', company: 'structured', compensation: 'structured' }, rawDescription: description };
  const { manualJobs = [] } = await chrome.storage.local.get('manualJobs') as { manualJobs?: { job: NormalizedJob; stage: import('../shared/stages').AppStage | null; createdAt: string }[] };
  await chrome.storage.local.set({ manualJobs: [{ job, stage: input.stage, createdAt: now, profileId: input.profileId ?? 'default' }, ...manualJobs] });
  return job;
}
