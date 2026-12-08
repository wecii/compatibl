const KEY = 'interviewGuides';
export interface GuideRecord { state: 'running' | 'done' | 'error'; at: string; file?: string; message?: string }
export async function getGuideRecords(profileId = 'default'): Promise<Record<string, GuideRecord>> {
  const { [KEY]: m } = (await chrome.storage.local.get(KEY)) as { [KEY]?: Record<string, GuideRecord> };
  return Object.fromEntries(Object.entries(m ?? {}).filter(([k]) => k.startsWith(`${profileId}::`)).map(([k, v]) => [k.slice(profileId.length + 2), v]));
}
export async function setGuideRecord(key: string, rec: GuideRecord, profileId = 'default') {
  const { [KEY]: all = {} } = (await chrome.storage.local.get(KEY)) as { [KEY]?: Record<string, GuideRecord> };
  await chrome.storage.local.set({ [KEY]: { ...all, [`${profileId}::${key}`]: rec } });
}
