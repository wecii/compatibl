const KEY = 'recruiterMessages';
/** Drafted recruiter messages per job, kept locally so they survive page reloads. */
export async function getRecruiterMessages(profileId = 'default'): Promise<Record<string, string>> {
  const { [KEY]: m } = (await chrome.storage.local.get(KEY)) as { [KEY]?: Record<string, string> };
  return Object.fromEntries(Object.entries(m ?? {}).filter(([k]) => k.startsWith(`${profileId}::`)).map(([k, v]) => [k.slice(profileId.length + 2), v]));
}
export async function saveRecruiterMessage(jobId: string, text: string, profileId = 'default'): Promise<void> {
  const { [KEY]: all = {} } = (await chrome.storage.local.get(KEY)) as { [KEY]?: Record<string, string> };
  await chrome.storage.local.set({ [KEY]: { ...all, [`${profileId}::${jobId}`]: text } });
}
