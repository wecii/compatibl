import type { JobCard, DetailJob, SiteAdapter } from './types';
import { extractJsonLdJob, findJobPostings } from './jsonld';
import { abs, contentKey, emptyInput, first, htmlToText, inferWorkModel, stableKey, stripFragment, text } from './util';

const JOBISH_URL = /\/(jobs?|careers?|positions?|openings?|vacanc(?:y|ies)|postings?)\/[^/?#]{3,}/i;
const JOBISH_PAGE = /\b(job|career|position|vacanc|opening|hiring|apply)/i;
const SECTION_WORDS = /\b(responsibilit|requirements?|qualifications?|what you('|’)ll|about the (role|job|team)|benefits|nice to have|who you are)/gi;

function microdata(doc: Document, url: URL) {
  const root = doc.querySelector('[itemtype*="schema.org/JobPosting" i]');
  if (!root) return null;
  const prop = (n: string) => root.querySelector(`[itemprop="${n}"]`);
  const val = (e: Element | null) => (e?.getAttribute('content') ?? text(e)) || null;
  const input = emptyInput('generic', url.toString());
  input.title = val(prop('title')) ?? val(prop('name'));
  const org = prop('hiringOrganization');
  input.company = val(org?.querySelector('[itemprop="name"]') ?? org ?? null);
  input.location = val(prop('jobLocation'));
  input.workModel = inferWorkModel(input.location);
  input.employmentType = val(prop('employmentType'));
  input.description = htmlToText(prop('description'));
  input.applyUrl = abs(prop('url')?.getAttribute('href') ?? prop('url')?.getAttribute('content'), url);
  return input.title && input.description.length >= 50 ? input : null;
}

function semantic(doc: Document, url: URL): { input: ReturnType<typeof emptyInput>; h1: HTMLElement } | null {
  const h1s = doc.querySelectorAll<HTMLElement>('h1');
  if (h1s.length !== 1) return null;
  const h1 = h1s[0];
  const title = text(h1);
  if (!title || title.length > 150) return null;
  if (!(JOBISH_URL.test(url.pathname) || JOBISH_PAGE.test(doc.title) || JOBISH_PAGE.test(url.pathname))) return null;
  const cands = [...doc.querySelectorAll<HTMLElement>('article, main, [class*="description" i], [id*="description" i], [class*="job-" i], [role="main"]')];
  let best: HTMLElement | null = null; let bestLen = 0;
  for (const c of cands) { const l = (c.textContent ?? '').length; if (l > bestLen && l < 20000) { best = c; bestLen = l; } }
  if (!best || bestLen < 300) return null;
  const desc = htmlToText(best);
  if ((desc.match(SECTION_WORDS) ?? []).length < 2) return null;
  const input = emptyInput('generic', url.toString());
  input.title = title;
  input.company = doc.querySelector<HTMLMetaElement>('meta[property="og:site_name"]')?.content || null;
  input.location = text(first(best, ['[class*="location" i]', '[itemprop="jobLocation"]']));
  input.workModel = inferWorkModel(input.location);
  input.description = desc;
  return { input, h1 };
}

export const generic: SiteAdapter = {
  id: 'generic',
  matches: () => true,
  extractDetail(doc, url): DetailJob | null {
    try {
      const ld = extractJsonLdJob(doc, url, 'generic');
      if (ld && ld.title && ld.description.length >= 50) {
        ld.url = url.toString();
        ld.applyUrl = ld.applyUrl ?? url.toString();
        return { key: stableKey('generic', ld.jobKey, url.toString()), input: ld, anchor: first(doc, ['h1']) };
      }
      const md = microdata(doc, url);
      if (md) return { key: stableKey('generic', null, url.toString()), input: md, anchor: first(doc, ['h1']) };
      const sem = semantic(doc, url);
      if (sem) return { key: stableKey('generic', null, url.toString()), input: sem.input, anchor: sem.h1 };
    } catch { /* fall through */ }
    return null;
  },
  extractCards(doc, url): JobCard[] {
    try {
      if (findJobPostings(doc).length || doc.querySelector('[itemtype*="JobPosting" i]')) return []; // detail page
      const links = [...doc.querySelectorAll<HTMLAnchorElement>('a[href]')].filter((a) => {
        const h = a.getAttribute('href') ?? '';
        const t = text(a) ?? '';
        if (!JOBISH_URL.test(h.split('?')[0]) || t.length < 5 || t.length > 160) return false;
        const u = abs(h, url);
        return !!u && new URL(u).origin === url.origin;
      });
      // group by parent-of-container + tag so only repeated structures count
      const groups = new Map<Element, { a: HTMLAnchorElement; row: HTMLElement }[]>();
      for (const a of links) {
        const row = a.closest<HTMLElement>('li, article, tr, div[class*="job" i], div[class*="card" i], div[class*="opening" i]');
        const parent = row?.parentElement;
        if (!row || !parent) continue;
        (groups.get(parent) ?? groups.set(parent, []).get(parent)!).push({ a, row });
      }
      let best: { a: HTMLAnchorElement; row: HTMLElement }[] = [];
      for (const g of groups.values()) { const uniq = new Set(g.map((x) => x.row)); if (uniq.size >= 3 && uniq.size > new Set(best.map((x) => x.row)).size) best = g; }
      if (best.length < 3) return [];
      const out = new Map<string, JobCard>();
      for (const { a, row } of best) {
        const href = abs(a.getAttribute('href'), url)!;
        const key = stableKey('generic', null, stripFragment(href));
        if (out.has(key)) continue;
        const input = emptyInput('generic', href);
        input.title = text(first(row, ['h1,h2,h3,h4,h5', '[class*="title" i]'])) ?? text(a);
        input.location = text(first(row, ['[class*="location" i]']));
        input.company = text(first(row, ['[class*="company" i]']));
        input.workModel = inferWorkModel(input.location) ?? inferWorkModel(text(row));
        input.jobKey = contentKey(stripFragment(href));
        out.set(key, { key, element: row, anchor: row, input });
      }
      return [...out.values()];
    } catch { return []; }
  },
};
