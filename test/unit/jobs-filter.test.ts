import { describe, expect, it } from 'vitest';
import { EMPTY_FILTERS, applyFilters, distinct, sortRows } from '../../src/jobs/filter';
import type { AnalyzedRow } from '../../src/shared/messages';

const row = (id: string, o: { title: string; company?: string; score: number | null; label?: string; applied?: boolean; at: string; wm?: string; country?: string; viol?: string[]; skills?: string[]; platform?: string; lang?: boolean; nc?: boolean }): AnalyzedRow => ({
  jobId: id, analyzedAt: o.at, applied: !!o.applied, appliedAt: o.applied ? o.at : null, flags: { language: { detected: o.lang ? ['German (B2)'] : [], override: null, active: !!o.lang }, notCompatible: !!o.nc },
  job: { id, metadata: { title: o.title, company: o.company ?? 'Acme', seniority: 'Senior', employmentType: 'Full-time', descriptionLanguage: 'en' }, location: { country: o.country ?? 'Germany', city: 'Berlin', workModel: (o.wm ?? 'hybrid') as never, remoteRestrictions: [] },
    requirements: { mustHave: (o.skills ?? []).map((s) => ({ text: s, skills: [s], kind: 'skill', explicit: true, evidence: null })), niceToHave: [], languages: [], experience: [] }, responsibilities: [], source: { platform: o.platform ?? 'linkedin', url: 'u', applyUrl: null, extractedAt: '', contentHash: '' } } as never,
  result: { overallScore: o.score, label: o.label ?? 'good', hardConstraintViolations: o.viol ?? [], explanation: '' } as never,
});
const rows = [
  row('a', { title: 'Backend Engineer', score: 90, label: 'strong', at: '2026-11-18T10:00:00Z', skills: ['TypeScript'] }),
  row('b', { title: 'Data Engineer', company: 'Globex', score: 55, label: 'partial', applied: true, at: '2026-11-20T10:00:00Z', wm: 'remote', country: 'Turkey', platform: 'lever' }),
  row('c', { title: 'Frontend Dev', score: 30, label: 'blocked', at: '2026-11-19T10:00:00Z', viol: ['x'] }),
  row('d', { title: 'Unknown fit', score: null, label: 'insufficient', at: '2026-11-17T10:00:00Z' }),
];

describe('jobs page filters', () => {
  it('default sort = most recently analyzed first; score sort; title sort', () => {
    expect(sortRows(rows, 'recent', true).map((r) => r.jobId)).toEqual(['b', 'c', 'a', 'd']);
    expect(sortRows(rows, 'score', true).map((r) => r.jobId)).toEqual(['a', 'b', 'c', 'd']); // null score last
    expect(sortRows(rows, 'title', false).map((r) => r.jobId)).toEqual(['a', 'b', 'c', 'd']);
  });
  it('filters by application status', () => {
    expect(applyFilters(rows, { ...EMPTY_FILTERS, applied: 'applied' }).map((r) => r.jobId)).toEqual(['b']);
    expect(applyFilters(rows, { ...EMPTY_FILTERS, applied: 'not-applied' }).map((r) => r.jobId)).toEqual(['a', 'c', 'd']);
  });
  it('filters by score, label, work model, country, platform, company, violations', () => {
    const ids = (f: Partial<typeof EMPTY_FILTERS>) => applyFilters(rows, { ...EMPTY_FILTERS, ...f }).map((r) => r.jobId);
    expect(ids({ minScore: 50 })).toEqual(['a', 'b']);
    expect(ids({ label: 'blocked' })).toEqual(['c']);
    expect(ids({ workModel: 'remote' })).toEqual(['b']);
    expect(ids({ country: 'turkey' })).toEqual(['b']);
    expect(ids({ platform: 'lever' })).toEqual(['b']);
    expect(ids({ company: 'Globex' })).toEqual(['b']);
    expect(ids({ violations: 'with' })).toEqual(['c']);
    expect(ids({ violations: 'without' })).toEqual(['a', 'b', 'd']);
  });
  it('free-text search (all terms) incl. skills; date window', () => {
    expect(applyFilters(rows, { ...EMPTY_FILTERS, q: 'typescript berlin' }).map((r) => r.jobId)).toEqual(['a']);
    expect(applyFilters(rows, { ...EMPTY_FILTERS, q: 'nonexistent' })).toEqual([]);
    const now = Date.parse('2026-11-20T12:00:00Z');
    expect(applyFilters(rows, { ...EMPTY_FILTERS, analyzedWithin: '1' }, now).map((r) => r.jobId)).toEqual(['b']);
    expect(applyFilters(rows, { ...EMPTY_FILTERS, analyzedWithin: '7' }, now)).toHaveLength(4);
  });
  it('distinct values for dropdowns skip unknown', () => {
    expect(distinct(rows, (r) => r.job.location.workModel)).toEqual(['hybrid', 'remote']);
  });
  it('filters by the language and NotCompatibl flags', () => {
    const r = [row('l', { title: 'A', score: 90, at: '2026-11-18T10:00:00Z', lang: true }), row('n', { title: 'B', score: 80, at: '2026-11-18T10:00:00Z', nc: true }), row('ok', { title: 'C', score: 70, at: '2026-11-18T10:00:00Z' })];
    const ids = (f: Partial<typeof EMPTY_FILTERS>) => applyFilters(r, { ...EMPTY_FILTERS, ...f }, Date.parse('2026-11-19T00:00:00Z')).map((x) => x.jobId);
    expect(ids({ language: 'requires' })).toEqual(['l']); expect(ids({ language: 'none' })).toEqual(['n', 'ok']);
    expect(ids({ notCompatible: 'only' })).toEqual(['n']); expect(ids({ notCompatible: 'hide' })).toEqual(['l', 'ok']);
  });
});
