import type { JobExtractionInput } from '../../shared/schemas';
import { abs, emptyInput, htmlToText, inferWorkModel } from './util';

export { htmlToText, contentKey } from './util';

/** Parse every application/ld+json block; malformed blocks are skipped. */
export function parseJsonLdBlocks(doc: Document): unknown[] {
  const out: unknown[] = [];
  doc.querySelectorAll('script[type="application/ld+json"]').forEach((s) => {
    try { out.push(JSON.parse(s.textContent ?? '')); } catch { /* ignore */ }
  });
  return out;
}
const isJob = (o: any): boolean => {
  const t = o?.['@type'];
  return (Array.isArray(t) ? t : [t]).some((x) => typeof x === 'string' && /(^|\/)JobPosting$/.test(x));
};
function collect(node: unknown, found: any[], depth = 0): void {
  if (!node || typeof node !== 'object' || depth > 6) return;
  if (Array.isArray(node)) { node.forEach((n) => collect(n, found, depth + 1)); return; }
  if (isJob(node)) { found.push(node); return; }
  const g = (node as any)['@graph'];
  if (g) collect(g, found, depth + 1);
}
export function findJobPostings(doc: Document): any[] {
  const found: any[] = [];
  collect(parseJsonLdBlocks(doc), found);
  return found;
}

const str = (v: any): string | null => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : null);
const arr = (v: any): any[] => (v == null ? [] : Array.isArray(v) ? v : [v]);
const num = (v: any): number | null => { const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : null; };
const PERIOD: Record<string, string> = { HOUR: 'hour', DAY: 'day', WEEK: 'week', MONTH: 'month', YEAR: 'year' };

export function mapJobPosting(jp: any, pageUrl: URL, platform: string): JobExtractionInput {
  const r = emptyInput(platform, pageUrl.toString());
  r.title = str(jp.title) ?? str(jp.name);
  const org = jp.hiringOrganization;
  r.company = typeof org === 'string' ? org.trim() || null : str(org?.name);
  const locs = arr(jp.jobLocation).map((l) => {
    const a = l?.address ?? l;
    if (typeof a === 'string') return a;
    return [str(a?.addressLocality), str(a?.addressRegion), str(typeof a?.addressCountry === 'object' ? a.addressCountry?.name : a?.addressCountry)].filter(Boolean).join(', ');
  }).filter(Boolean);
  const applicant = arr(jp.applicantLocationRequirements).map((a) => str(a?.name)).filter(Boolean) as string[];
  const remote = String(jp.jobLocationType ?? '').toUpperCase() === 'TELECOMMUTE';
  r.location = locs.join(' | ') || (applicant.length ? applicant.join(', ') : null);
  r.workModel = remote ? 'remote' : inferWorkModel(r.location);
  const et = arr(jp.employmentType).map(str).filter(Boolean) as string[];
  r.employmentType = et.length ? et.map((e) => e.replace(/_/g, ' ').toLowerCase()).join(', ') : null;
  r.seniority = null;
  const bs = jp.baseSalary;
  if (bs && typeof bs === 'object') {
    const v = bs.value ?? bs;
    const min = num(v?.minValue ?? (typeof v === 'object' ? undefined : v)) ?? num(v?.value);
    const max = num(v?.maxValue) ?? num(v?.value);
    const cur = str(bs.currency) ?? str(v?.currency);
    const unit = str(v?.unitText)?.toUpperCase() ?? null;
    if (min != null || max != null) {
      r.compensation = { minimum: min, maximum: max, currency: cur, period: unit ? PERIOD[unit] ?? unit.toLowerCase() : null };
      r.salaryText = `${min ?? ''}${max != null && max !== min ? `-${max}` : ''} ${cur ?? ''}${r.compensation.period ? `/${r.compensation.period}` : ''}`.trim();
    }
  }
  r.description = htmlToText(str(jp.description));
  r.applyUrl = abs(str(jp.url), pageUrl) ?? null;
  r.jobKey = str(jp.identifier?.value) ?? str(jp.identifier) ?? null;
  return r;
}

/** Deterministic JSON-LD extraction; null if no JobPosting. */
export function extractJsonLdJob(doc: Document, url: URL, platform: string): JobExtractionInput | null {
  try {
    const jp = findJobPostings(doc)[0];
    return jp ? mapJobPosting(jp, url, platform) : null;
  } catch { return null; }
}
