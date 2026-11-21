import type { StoredFlags } from '../shared/flags';

const KEY = 'jobFlags';
export type FlagName = 'language' | 'notCompatible';

export async function getStoredFlags(): Promise<Record<string, StoredFlags>> {
  const { [KEY]: f } = (await chrome.storage.local.get(KEY)) as { [KEY]?: Record<string, StoredFlags> };
  return f ?? {};
}
/** language: true/false = user override, null = back to automatic. notCompatible: true = set, false/null = cleared. Entries with nothing set are removed. */
export async function setFlag(jobId: string, flag: FlagName, value: boolean | null): Promise<StoredFlags> {
  const all = await getStoredFlags();
  const cur: StoredFlags = { ...(all[jobId] ?? {}) };
  if (flag === 'language') { if (value == null) delete cur.language; else cur.language = value; }
  else if (value) cur.notCompatible = true; else delete cur.notCompatible;
  const next = { ...all };
  if (Object.keys(cur).length) next[jobId] = cur; else delete next[jobId];
  await chrome.storage.local.set({ [KEY]: next });
  return cur;
}
