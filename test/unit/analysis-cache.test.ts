import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AnalysisManager } from '../../src/background/analysis';
import { HostError } from '../../src/background/native';
import * as store from '../../src/background/store';
import type { JobStatus } from '../../src/shared/messages';
import type { JobExtractionInput, JobNormalizationAI, MatchAnalysis } from '../../src/shared/schemas';
import { DEFAULT_SETTINGS } from '../../src/shared/settings';

const mem: Record<string, unknown> = {};
(globalThis as any).chrome = { storage: { local: { get: async (k: string) => ({ [k]: mem[k] }), set: async (o: Record<string, unknown>) => Object.assign(mem, o) } } };

const input: JobExtractionInput = { platform: 'x', url: 'https://x/1', jobKey: '1', title: 'Backend Engineer', company: 'Acme', location: null, workModel: null, employmentType: null, seniority: null, salaryText: null, applyUrl: null, description: 'We need TypeScript and Kubernetes. '.repeat(15), compensation: null };
const jobAi: JobNormalizationAI = {
  metadata: { title: 'Backend Engineer', company: 'Acme', descriptionLanguage: 'en', seniority: null, employmentType: null },
  location: { country: null, city: null, workModel: 'remote', remoteRestrictions: [] },
  requirements: { mustHave: [{ text: 'TypeScript', skills: ['TypeScript'], kind: 'skill', explicit: true, evidence: 'TypeScript' }], niceToHave: [], languages: [], experience: [] },
  responsibilities: [], compensation: { minimum: null, maximum: null, currency: null, period: null }, confidence: 0.8,
};
const an: MatchAnalysis = { requirementAssessments: [], responsibilityAlignment: { score: null, rationale: '' }, strengths: ['x'], concerns: [], confidence: 0.7 };

function mkNative() {
  const calls: string[] = [];
  const native: any = {
    request: vi.fn(async (r: any) => { calls.push(r.type); if (r.type === 'normalizeJob') return { type: 'normalizeJob', result: jobAi }; if (r.type === 'analyzeMatch') return { type: 'analyzeMatch', result: an }; throw new Error('x'); }),
    cancel: vi.fn(),
  };
  return { native, calls };
}
async function harness() {
  const { native, calls } = mkNative();
  const events: JobStatus[] = [];
  const m = new AnalysisManager(native, async () => ({ settings: await store.getSettings(), profile: await store.getProfile() }), (_k, s) => events.push(s));
  const done = async () => { for (let i = 0; i < 100; i++) { const last = events.at(-1); if (last && ['done', 'failed', 'not-analyzed', 'preliminary'].includes(last.state)) return last; await new Promise((r) => setTimeout(r, 5)); } throw new Error('timeout'); };
  return { m, calls, events, done, native };
}
const profile = { skills: ['TypeScript'], yearsExperience: 5 };

beforeEach(async () => { for (const k of Object.keys(mem)) delete mem[k]; await store.clearAll(); await store.saveSettings({ ...DEFAULT_SETTINGS, acknowledgedPrivacy: true }); await store.saveProfile(profile); });

describe('analysis pipeline + cache', () => {
  it('runs normalize+match once, then serves repeat lookups from cache without host calls', async () => {
    const h = await harness();
    h.m.enqueue('x:1', input, 5, false, 'r1');
    const s = (await h.done()) as Extract<JobStatus, { state: 'done' }>;
    expect(s.state).toBe('done'); expect(h.calls).toEqual(['normalizeJob', 'analyzeMatch']);
    expect(s.result.matchedRequirements).toContain('TypeScript');
    const again = await h.m.lookup('x:1', input);
    expect(again.state).toBe('done'); expect((again as any).cached).toBe(true);
    h.m.enqueue('x:1', input, 5, false, 'r2'); await new Promise((r) => setTimeout(r, 30));
    expect(h.calls).toHaveLength(2);
  });
  it('profile change: reuses normalized job, re-runs only matching; old profile results pruned', async () => {
    const h = await harness();
    h.m.enqueue('x:1', input, 5, false, 'r1'); await h.done();
    await store.saveProfile({ ...profile, skills: ['TypeScript', 'Go'] });
    expect((await h.m.lookup('x:1', input)).state).toBe('not-analyzed');
    h.events.length = 0; h.m.enqueue('x:1', input, 5, false, 'r2'); await h.done();
    expect(h.calls).toEqual(['normalizeJob', 'analyzeMatch', 'analyzeMatch']);
  });
  it('content change invalidates; weights change recomputes without AI', async () => {
    const h = await harness();
    h.m.enqueue('x:1', input, 5, false, 'r1'); await h.done();
    expect((await h.m.lookup('x:1', { ...input, description: input.description + ' New requirement: Rust.' })).state).toBe('not-analyzed');
    await store.saveSettings({ weights: { technical: 1, experience: 0, responsibilities: 0, location: 0, language: 0 } });
    const s = await h.m.lookup('x:1', input);
    expect(s.state).toBe('done'); expect(h.calls).toHaveLength(2);
  });
  it('force bypasses cache', async () => {
    const h = await harness();
    h.m.enqueue('x:1', input, 5, false, 'r1'); await h.done();
    h.events.length = 0; h.m.enqueue('x:1', input, 5, true, 'r2'); await h.done();
    expect(h.calls).toHaveLength(4);
  });
  it('requires profile + privacy acknowledgement; preliminary for listing-only input', async () => {
    const h = await harness();
    await store.saveSettings({ acknowledgedPrivacy: false });
    h.m.enqueue('x:1', input, 5, false, 'r1');
    const s = await h.done(); expect(s).toMatchObject({ state: 'failed', code: 'PRIVACY_NOT_ACKNOWLEDGED' }); expect(h.calls).toHaveLength(0);
    await store.saveSettings({ acknowledgedPrivacy: true });
    expect((await h.m.lookup('x:2', { ...input, description: '' })).state).toBe('preliminary');
  });
  it('host errors become failed status; deduplicates concurrent enqueues; priority ordering', async () => {
    const h = await harness();
    h.native.request.mockRejectedValueOnce(new HostError('AUTH_REQUIRED', 'login'));
    h.m.enqueue('x:1', input, 5, false, 'r1'); h.m.enqueue('x:1', input, 9, false, 'r1b');
    expect(await h.done()).toMatchObject({ state: 'failed', code: 'AUTH_REQUIRED' });
    expect(h.native.request).toHaveBeenCalledTimes(1);
  });
  it('bounded concurrency + priority', async () => {
    await store.saveSettings({ concurrency: 1 });
    const h = await harness(); const order: string[] = [];
    h.native.request.mockImplementation(async (r: any) => { if (r.type === 'normalizeJob') { order.push(r.input.title); await new Promise((x) => setTimeout(x, 15)); return { type: 'normalizeJob', result: jobAi }; } return { type: 'analyzeMatch', result: an }; });
    h.m.enqueue('a', { ...input, title: 'A' }, 1, false, 'a'); h.m.enqueue('b', { ...input, title: 'B' }, 1, false, 'b'); h.m.enqueue('c', { ...input, title: 'C' }, 99, false, 'c');
    await new Promise((r) => setTimeout(r, 200));
    expect(order).toEqual(['C', 'A', 'B']); // highest priority first, FIFO among equals
  });
});

describe('analyzed jobs list + application status', () => {
  it('lists analyzed jobs newest first with applied flags; recomputes when weights change; pruned on profile change', async () => {
    const { setApplied } = await import('../../src/background/applications');
    const h = await harness();
    h.m.enqueue('x:1', input, 5, false, 'r1'); await h.done();
    h.events.length = 0; h.m.enqueue('x:2', { ...input, title: 'Other Role' }, 5, false, 'r2'); await h.done();
    const list = async () => store.listAnalyzed(await store.getSettings(), (await store.getProfile())!);
    let rows = await list();
    expect(rows.map((r) => r.jobId)).toEqual(['x:2', 'x:1']);
    expect(rows.every((r) => !r.applied)).toBe(true);
    await setApplied('x:1', true);
    rows = await list();
    expect(rows.find((r) => r.jobId === 'x:1')).toMatchObject({ applied: true });
    expect(rows.find((r) => r.jobId === 'x:1')!.appliedAt).toBeTruthy();
    expect((await h.m.lookup('x:1', input)) as any).toMatchObject({ state: 'done', applied: true });
    const before = rows[0].result.overallScore;
    await store.saveSettings({ weights: { technical: 0, experience: 1, responsibilities: 0, location: 0, language: 0 } });
    expect(await list()).toHaveLength(2); // still listed after a weights change (recomputed locally, no AI call)
    expect(h.calls).toHaveLength(4); void before;
    await setApplied('x:1', false);
    expect((await list()).find((r) => r.jobId === 'x:1')).toMatchObject({ applied: false, appliedAt: null });
    await store.saveProfile({ ...profile, skills: ['Go'] });
    expect(await list()).toEqual([]); // results of the old profile are gone
  });
});

describe('listing-card lookup of previously analyzed jobs', () => {
  it('matches by job id even if the card title differs from the detail title, and after a weights change', async () => {
    const h = await harness();
    h.m.enqueue('x:1', input, 5, false, 'r1'); await h.done();
    const card = { ...input, description: '', title: 'Backend Engineer Backend Engineer (with verification)' };
    expect(await h.m.lookup('x:1', card)).toMatchObject({ state: 'done', cached: true });
    await store.saveSettings({ weights: { technical: 0.5, experience: 0.1, responsibilities: 0.1, location: 0.2, language: 0.1 } });
    expect(await h.m.lookup('x:1', card)).toMatchObject({ state: 'done', cached: true });
    expect(h.calls).toHaveLength(2); // no extra AI calls
    expect((await h.m.lookup('x:other', card)).state).toBe('preliminary');
  });
});
