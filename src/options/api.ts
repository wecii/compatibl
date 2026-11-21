import type { BgRequest, BgResponse } from '../shared/messages';

export async function send<T = unknown>(req: BgRequest): Promise<T> {
  let res: BgResponse<T> | undefined;
  try {
    res = (await chrome.runtime.sendMessage(req)) as BgResponse<T> | undefined;
  } catch (e) {
    throw new Error(`Extension background unavailable: ${(e as Error).message}`);
  }
  if (!res) throw new Error('No response from extension background.');
  if (!res.ok) throw new Error(`${res.error.code}: ${res.error.message}`);
  return res.data;
}
