import { NATIVE_HOST_NAME, PROTOCOL_VERSION } from '../shared/constants';
import type { ErrorCode, HostEvent, Request, Response, ResponseData } from '../shared/protocol';

export class HostError extends Error {
  constructor(public code: ErrorCode, message: string) { super(message); }
}
type DOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
type Pending = { onEvent?: (e: HostEvent) => void; resolve: (d: ResponseData) => void; reject: (e: HostError) => void; timer: ReturnType<typeof setTimeout> };

/** Persistent Native Messaging connection with request/response correlation. */
export class NativeClient {
  private port: chrome.runtime.Port | null = null;
  private pending = new Map<string, Pending>();
  private seq = 0;
  lastError: string | null = null;
  constructor(private connect: (name: string) => chrome.runtime.Port = (n) => chrome.runtime.connectNative(n)) {}

  get connected() { return this.port !== null; }

  private ensure(): chrome.runtime.Port {
    if (this.port) return this.port;
    const port = this.connect(NATIVE_HOST_NAME);
    port.onMessage.addListener((msg: Response | HostEvent) => this.onMessage(msg));
    port.onDisconnect.addListener(() => {
      const err = chrome.runtime.lastError?.message ?? 'Native host disconnected';
      this.lastError = err;
      this.port = null;
      for (const [id, p] of this.pending) { clearTimeout(p.timer); p.reject(new HostError('HOST_UNAVAILABLE', hostHint(err))); this.pending.delete(id); }
    });
    this.port = port;
    return port;
  }
  private onMessage(msg: Response | HostEvent) {
    const p = msg && this.pending.get(msg.id);
    if (!p) return;
    if ('event' in msg) { p.onEvent?.(msg); return; }
    clearTimeout(p.timer); this.pending.delete(msg.id);
    this.lastError = null;
    if (msg.ok) p.resolve(msg.data); else p.reject(new HostError(msg.error.code, msg.error.message));
  }
  nextId(): string { return `r${Date.now().toString(36)}${(this.seq++).toString(36)}`; }

  /** Send a request; `build` receives the id so callers can cancel by id. */
  request<T extends ResponseData['type']>(req: DOmit<Request, 'v' | 'id'> & { id?: string }, timeoutMs = 180_000, onEvent?: (e: HostEvent) => void): Promise<Extract<ResponseData, { type: T }>> {
    const id = req.id ?? this.nextId();
    return new Promise((resolve, reject) => {
      let port: chrome.runtime.Port;
      try { port = this.ensure(); } catch (e) { return reject(new HostError('HOST_UNAVAILABLE', hostHint(String(e)))); }
      const timer = setTimeout(() => { this.pending.delete(id); reject(new HostError('TIMEOUT', 'Native host did not respond in time')); }, timeoutMs);
      this.pending.set(id, { onEvent, resolve: resolve as (d: ResponseData) => void, reject, timer });
      try { port.postMessage({ ...req, v: PROTOCOL_VERSION, id }); } catch (e) { clearTimeout(timer); this.pending.delete(id); this.port = null; reject(new HostError('HOST_UNAVAILABLE', hostHint(String(e)))); }
    });
  }
  cancel(target: string) { try { this.port?.postMessage({ v: PROTOCOL_VERSION, id: this.nextId(), type: 'cancel', target }); } catch { /* ignore */ } }
  disconnect() { this.port?.disconnect(); this.port = null; }
}
function hostHint(raw: string): string {
  return /not found|forbidden|Specified native messaging host/i.test(raw)
    ? `Native host not reachable (${raw}). Run "npm run setup" and fully restart the browser, then "npm run doctor".`
    : `Native host error: ${raw}`;
}
