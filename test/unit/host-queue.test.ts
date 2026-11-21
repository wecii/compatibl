import { describe, expect, it } from 'vitest';
import { TaskQueue } from '../../src/host/queue';

const sleep = (ms: number, s?: AbortSignal) => new Promise<string>((res, rej) => { const t = setTimeout(() => res('ok'), ms); s?.addEventListener('abort', () => { clearTimeout(t); rej(new Error('aborted')); }); });

describe('TaskQueue', () => {
  it('bounds concurrency (max 4) and runs FIFO', async () => {
    const q = new TaskQueue(10, 50); expect(q.concurrency).toBe(4);
    const q2 = new TaskQueue(2, 50); let cur = 0, max = 0; const order: number[] = [];
    await Promise.all([1, 2, 3, 4, 5].map((i) => q2.enqueue(String(i), async () => { order.push(i); cur++; max = Math.max(max, cur); await sleep(20); cur--; }, 1000)));
    expect(max).toBe(2); expect(order).toEqual([1, 2, 3, 4, 5]);
  });
  it('rejects with QUEUE_FULL', async () => {
    const q = new TaskQueue(1, 2);
    const ps = [0, 1, 2].map((i) => q.enqueue(`a${i}`, (s) => sleep(30, s), 1000)); // 1 running + 2 waiting
    await expect(q.enqueue('x', (s) => sleep(1, s), 1000)).rejects.toMatchObject({ code: 'QUEUE_FULL' });
    await Promise.all(ps);
  });
  it('times out', async () => {
    const q = new TaskQueue(1); const t0 = Date.now();
    await expect(q.enqueue('t', (s) => sleep(5000, s), 50)).rejects.toMatchObject({ code: 'TIMEOUT' });
    expect(Date.now() - t0).toBeLessThan(1000);
  });
  it('cancels running and waiting tasks', async () => {
    const q = new TaskQueue(1);
    const a = q.enqueue('a', (s) => sleep(5000, s), 10000); const b = q.enqueue('b', (s) => sleep(5000, s), 10000);
    expect(q.cancel('b')).toBe(true); await expect(b).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(q.cancel('a')).toBe(true); await expect(a).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(q.cancel('zzz')).toBe(false);
    await expect(q.enqueue('c', async () => 5, 1000)).resolves.toBe(5);
  });
});
