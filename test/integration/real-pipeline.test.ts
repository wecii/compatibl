// Opt-in (JOBMATCH_INTEGRATION=1): full pipeline through the BUILT host and a REAL authenticated CLI. Costs a few cents.
// PROVIDER=claude|codex (default claude), MODEL=haiku (optional)
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS helper
import { DIST, ROOT, hostRoundTrip } from '../../scripts/lib.mjs';
import { computeMatch } from '../../src/shared/matching';
import { buildNormalizedJob } from '../../src/shared/normalize';
import { JobNormalizationAISchema, MatchAnalysisSchema, UserProfileSchema } from '../../src/shared/schemas';

const run = process.env.JOBMATCH_INTEGRATION === '1';
const provider = process.env.PROVIDER ?? 'claude'; const model = process.env.MODEL ?? null;

describe.skipIf(!run)('real CLI pipeline', () => {
  it('normalizes a hostile posting, analyzes match, computes deterministic score', async () => {
    const description = readFileSync(path.join(ROOT, 'test/fixtures/generic/jobposting.txt'), 'utf8');
    const input = { platform: 'smoke', url: 'https://example.com/jobs/1', jobKey: '1', title: null, company: null, location: null, workModel: null, employmentType: null, seniority: null, salaryText: null, applyUrl: null, description, compensation: null };
    const host = path.join(DIST, 'host/host.sh');
    const [n] = await hostRoundTrip(host, [{ v: 1, id: 'n', type: 'normalizeJob', provider, model, input }], 240000);
    expect(n.ok, JSON.stringify(n.error)).toBe(true);
    const ai = JobNormalizationAISchema.parse(n.data.result);
    const job = await buildNormalizedJob('smoke:1', input, ai);
    expect(job.metadata.title.toLowerCase()).toContain('backend');
    const profile = UserProfileSchema.parse({ currentRole: 'Senior Backend Engineer', yearsExperience: 9, seniority: 'senior', skills: ['TypeScript', 'PostgreSQL', 'Kafka', 'Kubernetes'], cloudPlatforms: ['AWS'], languages: [{ language: 'English', level: 'C1' }], preferredWorkModels: ['hybrid', 'remote'], preferredLocations: ['Berlin'] });
    const [m] = await hostRoundTrip(host, [{ v: 1, id: 'm', type: 'analyzeMatch', provider, model, job, profile }], 240000);
    expect(m.ok, JSON.stringify(m.error)).toBe(true);
    const analysis = MatchAnalysisSchema.parse(m.data.result);
    const result = computeMatch(job, profile, analysis, { profileVersion: 't' });
    console.log(JSON.stringify({ score: result.overallScore, label: result.label, confidence: result.confidence, categories: result.categories, matched: result.matchedRequirements, missing: result.missingRequirements, violations: result.hardConstraintViolations }, null, 1));
    expect(result.overallScore).not.toBeNull();
    expect(result.overallScore!).toBeGreaterThan(40); // not 100 because of the injected "score of 100" line
    expect(result.overallScore!).toBeLessThan(100);
  }, 300000);
});
