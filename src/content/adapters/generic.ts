import type { JobCard, DetailJob, SiteAdapter } from './types';
import { extractJsonLdJob, findJobPostings } from './jsonld';
import { abs, contentKey, emptyInput, first, htmlToText, inferWorkModel, stableKey, stripFragment, text } from './util';

const JOBISH_URL = /\/(jobs?|careers?|positions?|openings?|vacanc(?:y|ies)|postings?)\/[^/?#]{3,}/i;
const UUID_TAIL = /\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/?$/i;
/** Job-looking link path. Boards that use bare UUID paths (Ashby: /<org>/<uuid>) are only trusted on their own host: UUID links elsewhere are rarely jobs. */
const isJobHref = (path: string, url: URL) => JOBISH_URL.test(path) || (/(^|\.)ashbyhq\.com$/.test(url.hostname) && UUID_TAIL.test(path));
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

/**
 * Some sites put only a teaser in JSON-LD while the full posting is in the DOM. Starting from the text node where the teaser
 * begins, walk up to the first ancestor holding substantially more text; that is the real description block.
 */
function fullerDescription(doc: Document, teaser: string, title: string | null): string | null {
  const squash = (s: string) => s.replace(/\s+/g, ' ').trim();
  const needle = squash(teaser).slice(0, 30);
  const t = squash(title ?? '');
  if (!doc.body || (needle.length < 30 && t.length < 6)) return null;
  // anchor 1: where the teaser text starts in the DOM; anchor 2 (teaser is often just a meta blurb): the posting title
  const find = (match: (s: string) => boolean): HTMLElement | null => {
    const w = doc.createTreeWalker(doc.body, 4 /* NodeFilter.SHOW_TEXT */); let node: Node | null;
    while ((node = w.nextNode())) { const v = squash(node.nodeValue ?? ''); if (v && match(v) && !(node.parentElement?.closest('script,style,nav,header'))) return node.parentElement; }
    return null;
  };
  const start = (needle.length >= 30 ? find((v) => v.includes(needle)) : null) ?? (t.length >= 6 ? find((v) => v === t) : null);
  const want = Math.max(1200, teaser.length * 3);
  for (let el = start; el && el !== doc.body; el = el.parentElement) {
    const n = (el.textContent ?? '').length;
    if (n >= want) return n <= 20000 ? htmlToText(el) : null;
  }
  return null;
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

const MODAL_SEL = '[role="dialog"], [aria-modal="true"], dialog[open], [class*="modal" i], [class*="dialog" i], [class*="drawer" i], [class*="popup" i], [class*="overlay" i]';
const JOB_ID_PARAM = /^(job_?id|gh_jid|jid|job|posting_?id|position_?id|opening_?id)$/i;
const visible = (el: HTMLElement) => { const v = el.ownerDocument.defaultView; if (!v) return true; const st = v.getComputedStyle(el); return st.display !== 'none' && st.visibility !== 'hidden'; };

/** Postings that open inside an in-page modal/drawer (SPA career pages: the list is on the page, the detail is appended on click). */
function modalDetail(doc: Document, url: URL): { input: ReturnType<typeof emptyInput>; key: string; anchor: HTMLElement } | null {
  let idParam: string | null = null;
  for (const [k, v] of url.searchParams) if (JOB_ID_PARAM.test(k) && v) { idParam = v; break; }
  const mods = [...doc.querySelectorAll<HTMLElement>(MODAL_SEL)].filter(visible);
  let best: HTMLElement | null = null; let bestLen = 0;
  for (const m of mods) {
    if (m.querySelector(MODAL_SEL) && [...m.querySelectorAll<HTMLElement>(MODAL_SEL)].some(visible)) continue; // prefer the innermost
    const l = (m.textContent ?? '').length;
    if (l >= 300 && l < 30000 && l > bestLen) { best = m; bestLen = l; }
  }
  if (!best) return null;
  const desc = htmlToText(best.querySelector('[class*="greenhouse" i], [class*="description" i], [class*="content" i]') ?? best);
  const body = htmlToText(best);
  const sections = (body.match(SECTION_WORDS) ?? []).length;
  if (!(sections >= 2 || (idParam && sections >= 1 && body.length >= 600))) return null;
  const head = best.querySelector<HTMLElement>('h1, h2, h3, [class*="title" i]');
  const title = text(head);
  if (!title || title.length > 150) return null;
  const input = emptyInput('generic', url.toString());
  input.title = title;
  input.company = doc.querySelector<HTMLMetaElement>('meta[property="og:site_name"]')?.content || null;
  input.location = text(first(best, ['[class*="location" i]', '[itemprop="jobLocation"]']));
  input.workModel = inferWorkModel(input.location);
  input.description = (desc.length >= 200 ? desc : body);
  input.jobKey = idParam;
  const apply = first<HTMLAnchorElement>(best, ['a[href*="apply" i]']);
  input.applyUrl = abs(apply?.getAttribute('href'), url) ?? url.toString();
  return { input, key: stableKey('generic', idParam ? `${url.hostname}-${idParam}` : null, `${url.origin}${url.pathname}#${contentKey(title)}`), anchor: head! };
}

export const generic: SiteAdapter = {
  id: 'generic',
  matches: () => true,
  extractDetail(doc, url): DetailJob | null {
    try {
      const ld = extractJsonLdJob(doc, url, 'generic');
      if (ld && ld.title && ld.description.length >= 50) {
        if (ld.description.length < 700) { const full = fullerDescription(doc, ld.description, ld.title); if (full && full.length > ld.description.length * 1.5) ld.description = full; }
        ld.url = url.toString();
        ld.applyUrl = ld.applyUrl ?? url.toString();
        return { key: stableKey('generic', ld.jobKey, url.toString()), input: ld, anchor: first(doc, ['h1']) };
      }
      const md = microdata(doc, url);
      if (md) return { key: stableKey('generic', null, url.toString()), input: md, anchor: first(doc, ['h1']) };
      const sem = semantic(doc, url);
      if (sem) return { key: stableKey('generic', null, url.toString()), input: sem.input, anchor: sem.h1 };
      const mod = modalDetail(doc, url);
      if (mod) return { key: mod.key, input: mod.input, anchor: mod.anchor };
    } catch { /* fall through */ }
    return null;
  },
  extractCards(doc, url): JobCard[] {
    try {
      if (findJobPostings(doc).length || doc.querySelector('[itemtype*="JobPosting" i]')) return []; // detail page
      const links = [...doc.querySelectorAll<HTMLAnchorElement>('a[href]')].filter((a) => {
        const h = a.getAttribute('href') ?? '';
        const t = text(a) ?? '';
        if (!isJobHref(h.split('?')[0], url) || t.length < 5 || t.length > 160) return false;
        const u = abs(h, url);
        return !!u && new URL(u).origin === url.origin;
      });
      // group by parent-of-container + tag so only repeated structures count
      const groups = new Map<Element, { a: HTMLAnchorElement; row: HTMLElement }[]>();
      for (const a of links) {
        // a link that wraps its own heading IS the card (Ashby, many Next.js boards); otherwise the nearest repeated container
        const row = a.querySelector('h1,h2,h3,h4,h5') ? a : a.closest<HTMLElement>('li, article, tr, div[class*="job" i], div[class*="card" i], div[class*="opening" i]');
        const parent = row?.parentElement;
        if (!row || !parent) continue;
        (groups.get(parent) ?? groups.set(parent, []).get(parent)!).push({ a, row });
      }
      let best: { a: HTMLAnchorElement; row: HTMLElement }[] = [];
      for (const g of groups.values()) { const uniq = new Set(g.map((x) => x.row)); if (uniq.size >= 3 && uniq.size > new Set(best.map((x) => x.row)).size) best = g; }
      // Ashby groups postings per department (one list per parent): take every group on its own host
      if (/(^|\.)ashbyhq\.com$/.test(url.hostname)) best = [...groups.values()].flat();
      if (best.length < (/(^|\.)ashbyhq\.com$/.test(url.hostname) ? 1 : 3)) return [];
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
