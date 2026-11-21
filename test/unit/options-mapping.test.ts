import { describe, it, expect } from 'vitest';
import { addChip, emptyProfile, normalizeWeights, resumeToProfileDraft, validateProfile } from '../../src/options/mapping';
import { DEFAULT_WEIGHTS } from '../../src/shared/settings';
import { UserProfileSchema, type ResumeParseAI } from '../../src/shared/schemas';

const ai: ResumeParseAI = {
  currentRole: 'Staff Engineer', yearsExperience: 12, seniority: 'staff', skills: ['TypeScript'], frameworks: ['React'],
  cloudPlatforms: ['AWS'], architectureExperience: ['Event-driven'], industries: ['Fintech'],
  languages: [{ language: 'English', level: 'C1' }], preferredRoles: ['Tech Lead'], summary: 'Builds things.',
  skillYears: [{ skill: 'TypeScript', years: 8 }, { skill: ' ', years: 1 }],
};

describe('mapping', () => {
  it('maps resume parse to draft, skillYears array→record, keeps user constraints', () => {
    const base = { ...emptyProfile(), hardConstraints: { ...emptyProfile().hardConstraints, allowedCountries: ['DE'] } };
    const d = resumeToProfileDraft(ai, base);
    expect(d.skillYears).toEqual({ TypeScript: 8 });
    expect(d.hardConstraints.allowedCountries).toEqual(['DE']);
    expect(d.preferredRoles).toEqual(['Tech Lead']);
    expect(d.currentRole).toBe('Staff Engineer');
  });
  it('profile validate/serialize round-trip', () => {
    const d = resumeToProfileDraft(ai);
    const v = validateProfile(JSON.parse(JSON.stringify(d)));
    expect(v.ok).toBe(true);
    if (v.ok) expect(UserProfileSchema.parse(v.profile)).toEqual(d);
  });
  it('validate reports errors', () => {
    const v = validateProfile({ ...emptyProfile(), yearsExperience: 'lots' });
    expect(v.ok).toBe(false);
  });
  it('normalizes weights to sum 1 and falls back on zero', () => {
    const n = normalizeWeights({ technical: 2, experience: 2, responsibilities: 0, location: 0, language: 0 });
    expect(n.technical).toBe(0.5);
    expect(Object.values(normalizeWeights(DEFAULT_WEIGHTS)).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 2);
    expect(normalizeWeights({ technical: 0, experience: 0, responsibilities: 0, location: 0, language: 0 })).toEqual(DEFAULT_WEIGHTS);
  });
  it('addChip trims, splits commas, dedupes case-insensitively', () => {
    expect(addChip(['Go'], ' go, Rust ,, ')).toEqual(['Go', 'Rust']);
  });
});
