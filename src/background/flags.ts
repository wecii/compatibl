import type { StoredFlags } from '../shared/flags';

const KEY = 'jobFlags';
export type FlagName = 'language' | 'notCompatible';

export async function getStoredFlags(profileId = 'default'): Promise<Record<string, StoredFlags>> {
  const { [KEY]: f } = (await chrome.storage.local.get(KEY)) as { [KEY]?: Record<string, StoredFlags> };
  return Object.fromEntries(Object.entries(f ?? {}).filter(([k]) => k.startsWith(`${profileId}::`)).map(([k, v]) => [k.slice(profileId.length + 2), v]));
}
/** language: true/false = user override, null = back to automatic. notCompatible: true = set, false/null = cleared. Entries with nothing set are removed. */
export async function setFlag(jobId: string, flag: FlagName, value: boolean | null, profileId = 'default'): Promise<StoredFlags> {
  const { [KEY]: raw = {} } = (await chrome.storage.local.get(KEY)) as { [KEY]?: Record<string, StoredFlags> };
  const all = await getStoredFlags(profileId);
  const cur: StoredFlags = { ...(all[jobId] ?? {}) };
  if (flag === 'language') { if (value == null) delete cur.language; else cur.language = value; }
  else if (value) cur.notCompatible = true; else delete cur.notCompatible;
  const next = { ...raw }; const scoped = `${profileId}::${jobId}`;
  if (Object.keys(cur).length) next[scoped] = cur; else delete next[scoped];
  await chrome.storage.local.set({ [KEY]: next });
  return cur;
}
