import { describe, expect, it, vi, beforeEach } from 'vitest';

const store: Record<string, unknown> = {};
vi.stubGlobal('chrome', { storage: { local: { get: async (k: string) => ({ [k]: store[k] }), set: async (o: Record<string, unknown>) => { Object.assign(store, o); } } }, tabs: { create: vi.fn(), remove: vi.fn(), get: vi.fn(), sendMessage: vi.fn() } });
const { startOfDay, dayIn, dailyTick, setSourceDeps } = await import('../../src/background/sources');

describe('API + schedule helpers', () => {
  beforeEach(() => { for (const k of Object.keys(store)) delete store[k]; });
  it('start of the Berlin day as a UTC instant (winter and summer time)', () => {
    expect(startOfDay(new Date('2026-11-29T20:00:00Z'), 'Europe/Berlin').toISOString()).toBe('2026-11-28T23:00:00.000Z');
    expect(startOfDay(new Date('2026-07-10T10:00:00Z'), 'Europe/Berlin').toISOString()).toBe('2026-07-09T22:00:00.000Z');
  });
  it('maps an instant to the calendar day of a time zone', () => {
    const d = new Date('2026-11-28T23:30:00Z');
    expect(dayIn(d, 'Europe/Berlin')).toBe('2026-11-29');
    expect(dayIn(d, 'UTC')).toBe('2026-11-28');
  });
  it('daily scan runs once per day, only from 21:00 Istanbul time', async () => {
    const enq = vi.fn(); setSourceDeps({ enqueue: enq, isKnown: async () => true });
    vi.stubGlobal('fetch', vi.fn(async (u: string) => ({ ok: true, json: async () => (String(u).endsWith('/status') ? { updated_at: 'x' } : { jobs: [], next_cursor: null }) })));
    await dailyTick(new Date('2026-11-29T17:59:00Z')); // 20:59 Istanbul
    expect(store['sourcesLastAuto']).toBeUndefined();
    await dailyTick(new Date('2026-11-29T18:00:00Z')); // 21:00 Istanbul
    expect((store['sourcesLastAuto'] as Record<string, string>)['daily-berlin-jobs']).toBe('2026-11-29');
    const before = JSON.stringify(store['sourceRuns']);
    await dailyTick(new Date('2026-11-29T20:00:00Z')); // same day → no second run
    expect(JSON.stringify(store['sourceRuns'])).toBe(before);
  });
});
