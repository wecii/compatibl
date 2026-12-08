import { describe, expect, it } from 'vitest';
import { computeMatch } from '../../src/shared/matching';
import { buildNormalizedJob } from '../../src/shared/normalize';
import { JobNormalizationAISchema, NormalizedJobSchema, UserProfileSchema, type JobNormalizationAI, type MatchAnalysis } from '../../src/shared/schemas';
import { profileVersionOf, stableStringify } from '../../src/shared/hash';
import { DEFAULT_WEIGHTS } from '../../src/shared/settings';

const req = (text: string, skills: string[], kind: 'skill' | 'experience' = 'skill') => ({ text, skills, kind, explicit: true, evidence: text });
const ai = (over: Partial<JobNormalizationAI> = {}): JobNormalizationAI => ({
  metadata: { title: 'Senior Backend Engineer', company: 'Acme', descriptionLanguage: 'en', seniority: 'Senior', employmentType: 'Full-time' },
  location: { country: 'Germany', city: 'Berlin', workModel: 'hybrid', remoteRestrictions: [] },
  requirements: {
    mustHave: [req('TypeScript experience', ['TypeScript']), req('Kubernetes', ['k8s']), req('Rust', ['Rust'])],
    niceToHave: [req('GraphQL', ['GraphQL'])],
    languages: [{ language: 'English', level: 'C1', required: true, explicit: true, evidence: null }],
    experience: [{ area: 'software engineering', minYears: 5, maxYears: null, explicit: true, evidence: null }],
  },
  responsibilities: ['Build TypeScript services', 'Operate Kubernetes clusters'],
  compensation: { minimum: null, maximum: null, currency: null, period: null }, confidence: 0.9, ...over,
});
const input = { platform: 'x', url: 'https://x/j/1', jobKey: '1', title: null, company: null, location: null, workModel: null, employmentType: null, seniority: null, salaryText: null, applyUrl: null, description: 'd'.repeat(300), compensation: null };
const profile = (over = {}) => UserProfileSchema.parse({
  currentRole: 'Senior Engineer', yearsExperience: 8, seniority: 'senior', skills: ['TypeScript', 'Kubernetes', 'Go'], languages: [{ language: 'English', level: 'C1' }],
  preferredWorkModels: ['hybrid', 'remote'], preferredLocations: ['Berlin'], ...over,
});
const mk = async (a = ai()) => buildNormalizedJob('x:1', input, a, new Date('2026-01-01'));
const run = async (p = profile(), a: MatchAnalysis | null = null, jobAi = ai()) => computeMatch(await mk(jobAi), p, a, { profileVersion: 'v1', now: new Date('2026-01-01') });

describe('schemas', () => {
  it('validates normalized job and rejects garbage', async () => {
    expect(NormalizedJobSchema.safeParse(await mk()).success).toBe(true);
    expect(JobNormalizationAISchema.safeParse({ metadata: {} }).success).toBe(false);
  });
});

describe('matching', () => {
  it('is deterministic/reproducible', async () => {
    expect(await run()).toEqual(await run());
  });
  it('classifies match / gap and does not count unknown as negative', async () => {
    const r = await run();
    expect(r.matchedRequirements).toContain('TypeScript experience');
    expect(r.matchedRequirements).toContain('Kubernetes'); // alias k8s
    expect(r.missingRequirements).toContain('Rust');
    const withUnknown = await run(profile(), null, ai({ requirements: { ...ai().requirements, mustHave: [...ai().requirements.mustHave, req('Strong communication', [])] } }));
    expect(withUnknown.improvements).toContain('Strong communication'); // soft skill: never a gap / unknown, offered as CV improvement
    expect(withUnknown.missingRequirements).not.toContain('Strong communication');
    expect(withUnknown.categories.technical).toBe(r.categories.technical);
  });
  it('AI cannot fabricate a full match without evidence', async () => {
    const a: MatchAnalysis = { requirementAssessments: [{ requirement: 'Rust', status: 'match', evidence: '' }], responsibilityAlignment: { score: null, rationale: '' }, strengths: [], concerns: [], confidence: 0.5 };
    expect((await run(profile(), a)).partialMatches).toContain('Rust');
    a.requirementAssessments[0].evidence = 'Built a Rust CLI at previous job';
    expect((await run(profile(), a)).matchedRequirements).toContain('Rust');
  });
  it('renormalises weights over assessable categories', async () => {
    const r = await run(profile({ languages: [] , preferredWorkModels: [], preferredLocations: [] }));
    expect(r.categories.location).toBeNull();
    expect(Object.values(r.weightsUsed).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 3);
  });
  it('hard constraints cap a high score and are listed', async () => {
    const good = await run(profile({ skills: ['TypeScript', 'Kubernetes', 'Rust', 'GraphQL'] }));
    expect(good.overallScore!).toBeGreaterThan(70);
    const bad = await run(profile({ skills: ['TypeScript', 'Kubernetes', 'Rust', 'GraphQL'], hardConstraints: { allowedWorkModels: ['remote'] } }));
    expect(bad.hardConstraintViolations).toHaveLength(1);
    expect(bad.overallScore!).toBeLessThanOrEqual(39);
    expect(bad.label).toBe('blocked');
    expect(bad.rawScore!).toBeGreaterThan(70);
  });
  it('salary / keyword / company constraints', async () => {
    const job = ai({ compensation: { minimum: 50000, maximum: 60000, currency: 'EUR', period: 'year' } });
    const r = await run(profile({ hardConstraints: { minSalary: 90000, salaryCurrency: 'EUR', excludedKeywords: ['backend'], excludedCompanies: ['acme'] } }), null, job);
    expect(r.hardConstraintViolations.length).toBe(3);
  });
  it('returns insufficient (null score) instead of fabricating', async () => {
    const empty = ai({ requirements: { mustHave: [], niceToHave: [], languages: [], experience: [] }, responsibilities: [], location: { country: null, city: null, workModel: 'unknown', remoteRestrictions: [] }, metadata: { title: 'Engineer', company: null, descriptionLanguage: null, seniority: null, employmentType: null } });
    const r = await run(profile(), null, empty);
    expect(r.overallScore).toBeNull();
    expect(r.label).toBe('insufficient');
  });
  it('experience years and seniority', async () => {
    const lowYears = await run(profile({ yearsExperience: 2, seniority: '' }));
    expect(lowYears.missingRequirements.some((m) => m.includes('5+'))).toBe(true);
  });
  it('configurable weights change score', async () => {
    const j = await mk();
    const a = computeMatch(j, profile(), null, { profileVersion: 'v', weights: DEFAULT_WEIGHTS });
    const b = computeMatch(j, profile(), null, { profileVersion: 'v', weights: { ...DEFAULT_WEIGHTS, technical: 0, experience: 1, responsibilities: 0, location: 0, language: 0 } });
    expect(a.overallScore).not.toBe(b.overallScore);
  });
});

describe('profile versioning', () => {
  it('is stable across key order and changes with content', async () => {
    expect(stableStringify({ a: 1, b: 2 })).toBe(stableStringify({ b: 2, a: 1 }));
    expect(await profileVersionOf({ a: 1, b: 2 })).toBe(await profileVersionOf({ b: 2, a: 1 }));
    expect(await profileVersionOf({ a: 1 })).not.toBe(await profileVersionOf({ a: 2 }));
  });
});

describe('language level parsing', () => {
  it('understands "C1 (fluent)" and compares levels', async () => {
    const j = ai({ requirements: { ...ai().requirements, languages: [{ language: 'German', level: 'C1 (fluent)', required: true, explicit: true, evidence: null }] } });
    const low = await run(profile({ languages: [{ language: 'German', level: 'A2' }] }), null, j);
    expect(low.missingRequirements.some((m) => m.startsWith('German'))).toBe(true);
    const ok = await run(profile({ languages: [{ language: 'German', level: 'native' }] }), null, j);
    expect(ok.matchedRequirements.some((m) => m.startsWith('German'))).toBe(true);
  });
});
