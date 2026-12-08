import type { AppStage } from '../shared/stages';
export interface ApplicationComment { id: string; text: string; at: string; editedAt?: string }
export interface Application { applied: boolean; appliedAt: string | null; /** interview-process stage (only meaningful while applied) */ stage?: AppStage | null; stageAt?: string | null; /** Chronological private notes about this application. */ comments?: ApplicationComment[]; /** legacy: pre-stage boolean, read as stage 'rejected' */ rejected?: boolean }
const KEY = 'applications';
const scopedKey = (profileId: string, jobId: string) => `${profileId}::${jobId}`;

export async function getApplications(profileId = 'default'): Promise<Record<string, Application>> {
  const { [KEY]: a } = (await chrome.storage.local.get(KEY)) as { [KEY]?: Record<string, Application> };
  if (!a) return {};
  // The pre-profile application map belongs to the default profile. Keep those
  // records visible even after the first profile-scoped application is written.
  const legacy = profileId === 'default'
    ? Object.fromEntries(Object.entries(a).filter(([k]) => !k.includes('::')))
    : {};
  const scoped = Object.fromEntries(Object.entries(a)
    .filter(([k]) => k.startsWith(`${profileId}::`))
    .map(([k, v]) => [k.slice(profileId.length + 2), v]));
  return { ...legacy, ...scoped };
}
async function allApplications(): Promise<Record<string, Application>> {
  return ((await chrome.storage.local.get(KEY)) as { [KEY]?: Record<string, Application> })[KEY] ?? {};
}
export async function isApplied(jobId: string, profileId = 'default'): Promise<boolean> { return !!(await getApplications(profileId))[jobId]?.applied; }
export function stageOf(a: Application | undefined): AppStage | null { return a?.applied ? a.stage ?? (a.rejected ? 'rejected' : null) : null; }
export async function getStage(jobId: string, profileId = 'default'): Promise<AppStage | null> { return stageOf((await getApplications(profileId))[jobId]); }
/** Sets (or clears with null) the interview stage of an applied job. Un-applying always clears it. */
export async function setStage(jobId: string, stage: AppStage | null, profileId = 'default'): Promise<Application> {
  const all = await getApplications(profileId); const raw = await allApplications();
  const cur = all[jobId];
  const rec: Application = { ...cur, applied: true, appliedAt: cur?.appliedAt ?? new Date().toISOString(), stage, stageAt: stage ? new Date().toISOString() : null };
  await chrome.storage.local.set({ [KEY]: { ...raw, [scopedKey(profileId, jobId)]: rec } });
  return rec;
}
export async function setApplied(jobId: string, applied: boolean, profileId = 'default'): Promise<Application> {
  const all = await getApplications(profileId); const raw = await allApplications();
  const cur = all[jobId];
  const rec: Application = applied
    ? { ...cur, applied: true, appliedAt: cur?.appliedAt ?? new Date().toISOString() }
    : { ...cur, applied: false, appliedAt: null, stage: null, stageAt: null };
  await chrome.storage.local.set({ [KEY]: { ...raw, [scopedKey(profileId, jobId)]: rec } });
  return rec;
}
export async function addApplicationComment(jobId: string, text: string, profileId = 'default'): Promise<Application> {
  const clean = text.trim().slice(0, 2000);
  if (!clean) throw new Error('Comment cannot be empty');
  const all = await getApplications(profileId); const raw = await allApplications();
  const cur = all[jobId];
  if (!cur?.applied) throw new Error('Apply to the job before adding a comment');
  const rec: Application = { ...cur, comments: [...(cur.comments ?? []).map((c) => ({ ...c, id: c.id ?? crypto.randomUUID() })), { id: crypto.randomUUID(), text: clean, at: new Date().toISOString() }].slice(-100) };
  await chrome.storage.local.set({ [KEY]: { ...raw, [scopedKey(profileId, jobId)]: rec } });
  return rec;
}
export async function updateApplicationComment(jobId: string, commentId: string, text: string, profileId = 'default'): Promise<Application> {
  const clean = text.trim().slice(0, 2000);
  if (!clean) throw new Error('Comment cannot be empty');
  const all = await getApplications(profileId); const raw = await allApplications(); const cur = all[jobId];
  if (!cur?.applied) throw new Error('Application not found');
  const comments = (cur.comments ?? []).map((c) => ({ ...c, id: c.id ?? crypto.randomUUID() }));
  const index = comments.findIndex((c) => c.id === commentId);
  if (index < 0) throw new Error('Comment not found');
  comments[index] = { ...comments[index], text: clean, editedAt: new Date().toISOString() };
  const rec = { ...cur, comments };
  await chrome.storage.local.set({ [KEY]: { ...raw, [scopedKey(profileId, jobId)]: rec } });
  return rec;
}
export async function deleteApplicationComment(jobId: string, commentId: string, profileId = 'default'): Promise<Application> {
  const all = await getApplications(profileId); const raw = await allApplications(); const cur = all[jobId];
  if (!cur?.applied) throw new Error('Application not found');
  const comments = (cur.comments ?? []).map((c) => ({ ...c, id: c.id ?? crypto.randomUUID() }));
  if (!comments.some((c) => c.id === commentId)) throw new Error('Comment not found');
  const rec = { ...cur, comments: comments.filter((c) => c.id !== commentId) };
  await chrome.storage.local.set({ [KEY]: { ...raw, [scopedKey(profileId, jobId)]: rec } });
  return rec;
}
