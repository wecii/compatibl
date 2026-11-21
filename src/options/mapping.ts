import { UserProfileSchema, type ResumeParseAI, type UserProfile } from '../shared/schemas';
import { DEFAULT_WEIGHTS } from '../shared/settings';
import type { Weights } from '../shared/schemas';

export function emptyProfile(): UserProfile {
  return UserProfileSchema.parse({});
}

/** Map AI resume parse into a profile draft; preserves preferences/constraints already in `base`. */
export function resumeToProfileDraft(ai: ResumeParseAI, base: UserProfile = emptyProfile()): UserProfile {
  const skillYears: Record<string, number> = {};
  for (const { skill, years } of ai.skillYears) if (skill.trim()) skillYears[skill.trim()] = years;
  return UserProfileSchema.parse({
    ...base,
    currentRole: ai.currentRole,
    yearsExperience: ai.yearsExperience,
    seniority: ai.seniority,
    skills: ai.skills,
    frameworks: ai.frameworks,
    cloudPlatforms: ai.cloudPlatforms,
    architectureExperience: ai.architectureExperience,
    industries: ai.industries,
    languages: ai.languages,
    preferredRoles: base.preferredRoles.length ? base.preferredRoles : ai.preferredRoles,
    summary: ai.summary,
    skillYears,
  });
}

/** Validate a form draft; returns profile or readable error list. */
export function validateProfile(draft: unknown): { ok: true; profile: UserProfile } | { ok: false; errors: string[] } {
  const r = UserProfileSchema.safeParse(draft);
  if (r.success) return { ok: true, profile: r.data };
  return { ok: false, errors: r.error.issues.map((i) => `${i.path.join('.') || 'profile'}: ${i.message}`) };
}

/** Normalize weights so they sum to 1; falls back to defaults when all zero/invalid. */
export function normalizeWeights(w: Weights): Weights {
  const clean = Object.fromEntries(Object.entries(w).map(([k, v]) => [k, Number.isFinite(v) && v > 0 ? v : 0])) as Weights;
  const sum = Object.values(clean).reduce((a, b) => a + b, 0);
  if (sum <= 0) return { ...DEFAULT_WEIGHTS };
  return Object.fromEntries(Object.entries(clean).map(([k, v]) => [k, Math.round((v / sum) * 1000) / 1000])) as Weights;
}

/** Add a chip: trims, drops empties and case-insensitive duplicates. */
export function addChip(list: string[], raw: string): string[] {
  const out = [...list];
  for (const part of raw.split(',')) {
    const v = part.trim();
    if (v && !out.some((x) => x.toLowerCase() === v.toLowerCase())) out.push(v);
  }
  return out;
}
