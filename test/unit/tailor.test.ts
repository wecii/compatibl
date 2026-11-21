import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AnalysisManager } from '../../src/background/analysis';
import * as store from '../../src/background/store';
import { tailorDocument } from '../../src/background/tailor';
import { DEFAULT_SETTINGS } from '../../src/shared/settings';

const mem: Record<string, unknown> = {};
(globalThis as any).chrome = { storage: { local: { get: async (k: string) => ({ [k]: mem[k] }), set: async (o: Record<string, unknown>) => Object.assign(mem, o) } } };

const input: any = { platform: 'x', url: 'https://x/1', jobKey: '1', title: 'Backend Engineer', company: 'Acme', location: null, workModel: null, employmentType: null, seniority: null, salaryText: null, applyUrl: null, description: 'We need Go in production and Kubernetes. '.repeat(15), compensation: null };
const jobAi = {
  metadata: { title: 'Backend Engineer', company: 'Acme', descriptionLanguage: 'en', seniority: null, employmentType: null },
  location: { country: null, city: null, workModel: 'remote', remoteRestrictions: [] },
  requirements: { mustHave: [{ text: 'Go in production', skills: ['Go'], kind: 'skill', explicit: true, evidence: 'Go' }, { text: 'Kubernetes', skills: ['Kubernetes'], kind: 'skill', explicit: true, evidence: null }], niceToHave: [], languages: [], experience: [] },
  responsibilities: [], compensation: { minimum: null, maximum: null, currency: null, period: null }, confidence: 0.8,
};
const analysis = { requirementAssessments: [{ requirement: 'Go in production', status: 'partial', evidence: 'CV lists Go services' }, { requirement: 'Kubernetes', status: 'gap', evidence: '' }], responsibilityAlignment: { score: null, rationale: '' }, strengths: ['Go'], concerns: [], confidence: 0.7 };
const native: any = { request: vi.fn() };

async function analyze() {
  const n: any = { request: async (r: any) => (r.type === 'normalizeJob' ? { result: jobAi } : { result: analysis }), cancel() {} };
  const done = new Promise<void>((res) => { const m = new AnalysisManager(n, async () => ({ settings: await store.getSettings(), profile: await store.getProfile() }), (_k, s) => { if (s.state === 'done') res(); }); m.enqueue('x:1', input, 5, false, 'r1'); });
  await done;
}

beforeEach(async () => { for (const k of Object.keys(mem)) delete mem[k]; native.request.mockReset(); await store.clearAll(); await store.saveSettings({ ...DEFAULT_SETTINGS, acknowledgedPrivacy: true }); await store.saveProfile({ skills: ['Go'], yearsExperience: 5 }); });

describe('tailorDocument', () => {
  it('requires the base CV, the template (letter only) and an analyzed job', async () => {
    await expect(tailorDocument(native, 'x:1', 'cv')).rejects.toThrow(/base CV/);
    await store.saveDocs({ baseCv: 'Senior engineer\n- Go services' });
    await expect(tailorDocument(native, 'x:1', 'cv')).rejects.toThrow(/Analyze this job first/);
    await analyze();
    await expect(tailorDocument(native, 'x:1', 'coverLetter')).rejects.toThrow(/template/);
    expect(native.request).not.toHaveBeenCalled();
  });
  it('sends job + analysis-derived context + docs to the host and returns where files were written', async () => {
    await analyze();
    await store.saveDocs({ baseCv: 'Senior engineer\n- Go services', coverLetterTemplate: 'Dear team', candidateNotes: 'Go in prod 2y' });
    native.request.mockResolvedValue({ result: { cvMarkdown: '# x', changes: [{ kind: 'reworded', before: 'Go', after: 'Go in production', requirement: 'Go in production', needsReview: true }], notClaimed: ['Kubernetes'] }, saved: { dir: '/o/acme', files: ['/o/acme/cv.md'] } });
    const o = await tailorDocument(native, 'x:1', 'cv');
    const req = native.request.mock.calls[0][0];
    expect(req).toMatchObject({ type: 'tailorCv', context: { gaps: ['Kubernetes'], matched: [{ requirement: 'Go in production', evidence: 'Profile lists: go' }], partial: [] }, docs: { candidateNotes: 'Go in prod 2y' } });
    expect(o).toMatchObject({ dir: '/o/acme', files: ['/o/acme/cv.md'], notClaimed: ['Kubernetes'] });
    expect(o.changes[0].needsReview).toBe(true);
  });
});
