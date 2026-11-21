import { languageStatus } from './matching';
import type { JobMatchResult, NormalizedJob, UserProfile } from './schemas';

/**
 * Two per-job flags that change how a stored result is presented:
 *  - language: the posting REQUIRES a language the profile lacks. Derived from the analysis; the user can force it on/off.
 *  - notCompatible: set by the user only ("NotCompatibl").
 * They are applied when a result is read (never written into the cached result), so re-analysis and weight changes keep them.
 */
export interface LanguageFlag {
  /** Required languages the profile lacks, e.g. "German (B2)". Empty = nothing detected. */
  detected: string[];
  /** User choice: true = requires, false = does not matter, null = follow the analysis. */
  override: boolean | null;
  /** What actually applies. */
  active: boolean;
}
export interface JobFlags { language: LanguageFlag; notCompatible: boolean }
/** What the user chose, as stored (absent = automatic / off). */
export interface StoredFlags { language?: boolean; notCompatible?: boolean }

export function languageBlockers(job: NormalizedJob, profile: UserProfile): string[] {
  return job.requirements.languages
    .filter((l) => l.required && languageStatus(l, profile).status === 'gap')
    .map((l) => `${l.language}${l.level ? ` (${l.level})` : ''}`);
}

export function makeFlags(detected: string[], stored: StoredFlags | undefined): JobFlags {
  const override = stored?.language ?? null;
  return { language: { detected, override, active: override ?? detected.length > 0 }, notCompatible: !!stored?.notCompatible };
}

/** The result as the user should see it: flags act like hard constraints (score capped at 39); NotCompatibl gets its own label. */
export function applyFlags(result: JobMatchResult, flags: JobFlags): JobMatchResult {
  const violations = [...result.hardConstraintViolations];
  if (flags.language.active) violations.push(flags.language.detected.length ? `Requires a language you do not speak: ${flags.language.detected.join(', ')}` : 'Marked by you: requires a language you do not speak');
  if (flags.notCompatible) violations.push('Marked by you as not compatible');
  if (violations.length === result.hardConstraintViolations.length) return result;
  const capped = result.capped || (result.overallScore != null && result.overallScore > 39);
  const overallScore = result.overallScore != null && result.overallScore > 39 ? 39 : result.overallScore;
  const label: JobMatchResult['label'] = flags.notCompatible ? 'incompatible' : result.label === 'insufficient' ? 'insufficient' : 'blocked';
  return {
    ...result, hardConstraintViolations: violations, overallScore, capped, label,
    rawScore: result.rawScore ?? null,
    explanation: `${result.explanation} ${violations.slice(result.hardConstraintViolations.length).join('; ')}. Score capped.`.trim(),
  };
}
