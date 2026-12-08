import type { InterviewPrep } from '../shared/schemas';
const KEY = 'interviewPrep';
/** Generated interview preparation per job, kept locally so it survives page reloads. */
export async function getInterviewPreps(profileId = 'default'): Promise<Record<string, InterviewPrep>> {
  const { [KEY]: m } = (await chrome.storage.local.get(KEY)) as { [KEY]?: Record<string, InterviewPrep> };
  return Object.fromEntries(Object.entries(m ?? {}).filter(([k]) => k.startsWith(`${profileId}::`)).map(([k, v]) => [k.slice(profileId.length + 2), v]));
}
export async function saveInterviewPrep(jobId: string, prep: InterviewPrep, profileId = 'default'): Promise<void> {
  const { [KEY]: all = {} } = (await chrome.storage.local.get(KEY)) as { [KEY]?: Record<string, InterviewPrep> };
  await chrome.storage.local.set({ [KEY]: { ...all, [`${profileId}::${jobId}`]: prep } });
}
