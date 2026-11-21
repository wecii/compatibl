import type { AnalyzedRow } from '../shared/messages';

export interface Filters {
  q: string;
  applied: 'all' | 'applied' | 'not-applied';
  minScore: number;
  label: string;          // '' = any (strong/good/partial/weak/blocked/insufficient)
  workModel: string;      // '' = any
  platform: string;
  company: string;
  country: string;
  city: string;
  seniority: string;
  employmentType: string;
  violations: 'all' | 'with' | 'without';
  /** language flag: requires a language I don't speak */
  language: 'all' | 'requires' | 'none';
  /** NotCompatibl flag */
  notCompatible: 'all' | 'only' | 'hide';
  analyzedWithin: 'all' | '1' | '7' | '30';
}
export const EMPTY_FILTERS: Filters = { q: '', applied: 'all', minScore: 0, label: '', workModel: '', platform: '', company: '', country: '', city: '', seniority: '', employmentType: '', violations: 'all', language: 'all', notCompatible: 'all', analyzedWithin: 'all' };

export type SortKey = 'recent' | 'score' | 'title' | 'company';
const eq = (a: string | null | undefined, b: string) => !b || (a ?? '').toLowerCase() === b.toLowerCase();

export function searchText(r: AnalyzedRow): string {
  const j = r.job;
  return [j.metadata.title, j.metadata.company, j.location.city, j.location.country, j.metadata.seniority, j.metadata.employmentType, r.result.explanation,
    ...j.requirements.mustHave.flatMap((x) => [x.text, ...x.skills]), ...j.requirements.niceToHave.flatMap((x) => [x.text, ...x.skills]), ...j.responsibilities].join(' ').toLowerCase();
}

export function applyFilters(rows: AnalyzedRow[], f: Filters, now = Date.now()): AnalyzedRow[] {
  const q = f.q.trim().toLowerCase();
  const maxAge = f.analyzedWithin === 'all' ? Infinity : Number(f.analyzedWithin) * 86_400_000;
  return rows.filter((r) => {
    const j = r.job, s = r.result.overallScore;
    if (f.applied === 'applied' && !r.applied) return false;
    if (f.applied === 'not-applied' && r.applied) return false;
    if (f.minScore > 0 && (s == null || s < f.minScore)) return false;
    if (f.label && r.result.label !== f.label) return false;
    if (!eq(j.location.workModel, f.workModel) || !eq(j.source.platform, f.platform) || !eq(j.metadata.company, f.company)) return false;
    if (!eq(j.location.country, f.country) || !eq(j.location.city, f.city) || !eq(j.metadata.seniority, f.seniority) || !eq(j.metadata.employmentType, f.employmentType)) return false;
    if (f.violations === 'with' && r.result.hardConstraintViolations.length === 0) return false;
    if (f.violations === 'without' && r.result.hardConstraintViolations.length > 0) return false;
    if (f.language === 'requires' && !r.flags.language.active) return false;
    if (f.language === 'none' && r.flags.language.active) return false;
    if (f.notCompatible === 'only' && !r.flags.notCompatible) return false;
    if (f.notCompatible === 'hide' && r.flags.notCompatible) return false;
    if (now - Date.parse(r.analyzedAt) > maxAge) return false;
    return !q || q.split(/\s+/).every((t) => searchText(r).includes(t));
  });
}

export function sortRows(rows: AnalyzedRow[], key: SortKey, desc: boolean): AnalyzedRow[] {
  const dir = desc ? -1 : 1;
  const cmp = (a: AnalyzedRow, b: AnalyzedRow): number => {
    switch (key) {
      case 'score': return ((a.result.overallScore ?? -1) - (b.result.overallScore ?? -1)) || a.analyzedAt.localeCompare(b.analyzedAt);
      case 'title': return a.job.metadata.title.localeCompare(b.job.metadata.title);
      case 'company': return (a.job.metadata.company ?? '').localeCompare(b.job.metadata.company ?? '');
      default: return a.analyzedAt.localeCompare(b.analyzedAt);
    }
  };
  return [...rows].sort((a, b) => dir * cmp(a, b));
}

/** Distinct non-empty values for a filter dropdown. */
export function distinct(rows: AnalyzedRow[], pick: (r: AnalyzedRow) => string | null | undefined): string[] {
  return [...new Set(rows.map(pick).filter((v): v is string => !!v && v !== 'unknown'))].sort((a, b) => a.localeCompare(b));
}
