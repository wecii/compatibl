import { HostError } from './common';

interface Item {
  id: string;
  run: (signal: AbortSignal) => Promise<unknown>;
  timeoutMs: number;
  resolve: (v: any) => void;
  reject: (e: unknown) => void;
  ctrl: AbortController;
  started: boolean;
  timer?: NodeJS.Timeout;
  reason?: HostError;
}

/** Bounded FIFO queue with fixed concurrency, per-task timeout and cancellation. */
export class TaskQueue {
  private waiting: Item[] = [];
  private active = new Map<string, Item>();
  readonly concurrency: number;
  constructor(concurrency = 2, private maxQueue = 50) {
    this.concurrency = Math.max(1, Math.min(4, Math.floor(concurrency)));
  }
  get size() { return this.waiting.length; }
  get running() { return this.active.size; }

  enqueue<T>(id: string, run: (signal: AbortSignal) => Promise<T>, timeoutMs: number): Promise<T> {
    if (this.waiting.length >= this.maxQueue) return Promise.reject(new HostError('QUEUE_FULL', 'host queue is full'));
    if (this.active.has(id) || this.waiting.some((w) => w.id === id)) return Promise.reject(new HostError('BAD_REQUEST', 'duplicate request id'));
    return new Promise<T>((resolve, reject) => {
      this.waiting.push({ id, run, timeoutMs, resolve, reject, ctrl: new AbortController(), started: false });
      this.pump();
    });
  }

  cancel(id: string): boolean {
    const w = this.waiting.findIndex((x) => x.id === id);
    if (w >= 0) {
      const [it] = this.waiting.splice(w, 1);
      it.reject(new HostError('CANCELLED', 'cancelled'));
      return true;
    }
    const a = this.active.get(id);
    if (a) { a.reason = new HostError('CANCELLED', 'cancelled'); a.ctrl.abort(); return true; }
    return false;
  }

  cancelAll() { for (const id of [...this.waiting.map((w) => w.id), ...this.active.keys()]) this.cancel(id); }

  private pump() {
    while (this.active.size < this.concurrency && this.waiting.length) {
      const it = this.waiting.shift()!;
      it.started = true;
      this.active.set(it.id, it);
      it.timer = setTimeout(() => { it.reason = new HostError('TIMEOUT', `timed out after ${it.timeoutMs}ms`); it.ctrl.abort(); }, it.timeoutMs);
      const finish = (fn: () => void) => { clearTimeout(it.timer); this.active.delete(it.id); fn(); this.pump(); };
      // Settle as soon as aborted, even if the task is slow to wind down.
      const aborted = new Promise<never>((_, rej) => it.ctrl.signal.addEventListener('abort', () => rej(it.reason ?? new HostError('CANCELLED', 'cancelled')), { once: true }));
      Promise.race([it.run(it.ctrl.signal), aborted]).then(
        (v) => finish(() => it.resolve(v)),
        (e) => finish(() => it.reject(it.reason ?? e)),
      );
    }
  }
}
