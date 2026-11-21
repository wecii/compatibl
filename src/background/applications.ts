export interface Application { applied: boolean; appliedAt: string | null }
const KEY = 'applications';

export async function getApplications(): Promise<Record<string, Application>> {
  const { [KEY]: a } = (await chrome.storage.local.get(KEY)) as { [KEY]?: Record<string, Application> };
  return a ?? {};
}
export async function isApplied(jobId: string): Promise<boolean> { return !!(await getApplications())[jobId]?.applied; }
export async function setApplied(jobId: string, applied: boolean): Promise<Application> {
  const all = await getApplications();
  const rec: Application = { applied, appliedAt: applied ? new Date().toISOString() : null };
  await chrome.storage.local.set({ [KEY]: { ...all, [jobId]: rec } });
  return rec;
}
