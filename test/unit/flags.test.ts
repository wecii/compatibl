import { describe, expect, it } from 'vitest';
import { applyFlags, languageBlockers, makeFlags } from '../../src/shared/flags';
import { normalizedJob, profile } from './host-util';

const lang = (language: string, level: string | null, required: boolean) => ({ language, level, required, explicit: true, evidence: null });
const job = (languages: ReturnType<typeof lang>[]) => ({ ...normalizedJob(), requirements: { ...normalizedJob().requirements, languages } }) as any;
const prof = (languages: { language: string; level: string }[]) => ({ ...profile(), languages }) as any;
const result = (o: object = {}) => ({ overallScore: 88, rawScore: 88, capped: false, label: 'strong', hardConstraintViolations: [], explanation: 'Score 88/100.', ...o }) as any;

describe('languageBlockers', () => {
  it('only REQUIRED languages the profile lacks (or is two+ levels short of) are blockers', () => {
    const p = prof([{ language: 'English', level: 'C1' }]);
    expect(languageBlockers(job([lang('German', 'B2', true), lang('English', 'B2', true), lang('French', null, false)]), p)).toEqual(['German (B2)']);
    expect(languageBlockers(job([lang('German', null, true)]), p)).toEqual(['German']);
  });
  it('one level short (partial) and unknown profile languages are not blockers', () => {
    expect(languageBlockers(job([lang('German', 'C1', true)]), prof([{ language: 'German', level: 'B2' }]))).toEqual([]);
    expect(languageBlockers(job([lang('German', 'B2', true)]), prof([]))).toEqual([]); // nothing known → not claimed
  });
});

describe('makeFlags / applyFlags', () => {
  it('automatic follows the detection; the user override wins either way', () => {
    expect(makeFlags(['German'], undefined).language).toEqual({ detected: ['German'], override: null, active: true });
    expect(makeFlags(['German'], { language: false }).language).toMatchObject({ override: false, active: false });
    expect(makeFlags([], { language: true }).language).toMatchObject({ override: true, active: true });
  });
  it('nothing active → the result is returned untouched', () => {
    const r = result(); expect(applyFlags(r, makeFlags([], undefined))).toBe(r);
    expect(applyFlags(r, makeFlags(['German'], { language: false }))).toBe(r);
  });
  it('language blocker acts like a hard constraint: score capped at 39, label blocked, reason listed', () => {
    const out = applyFlags(result(), makeFlags(['German (B2)'], undefined));
    expect(out).toMatchObject({ overallScore: 39, capped: true, label: 'blocked' });
    expect(out.hardConstraintViolations).toEqual([expect.stringContaining('German (B2)')]);
    expect(out.rawScore).toBe(88); expect(out.explanation).toContain('Score capped');
  });
  it('manual language flag without a detection explains itself', () => {
    expect(applyFlags(result(), makeFlags([], { language: true })).hardConstraintViolations[0]).toContain('Marked by you');
  });
  it('NotCompatibl gets its own label and wins over blocked; a low score stays as it is', () => {
    const out = applyFlags(result(), makeFlags(['German'], { notCompatible: true }));
    expect(out.label).toBe('incompatible'); expect(out.overallScore).toBe(39); expect(out.hardConstraintViolations).toHaveLength(2);
    expect(applyFlags(result({ overallScore: 25, label: 'weak' }), makeFlags([], { notCompatible: true })).overallScore).toBe(25);
    expect(applyFlags(result({ overallScore: null, rawScore: null, label: 'insufficient' }), makeFlags([], { notCompatible: true })).label).toBe('incompatible');
    expect(applyFlags(result({ overallScore: null, rawScore: null, label: 'insufficient' }), makeFlags(['German'], undefined)).label).toBe('insufficient');
  });
});
