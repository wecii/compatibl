import type { SiteAdapter, JobCard } from './types';
import { extractJsonLdJob } from './jsonld';
import { abs, emptyInput, first, htmlToText, inferWorkModel, stableKey, text } from './util';

const ID = /\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;
const slug = (u: URL) => u.pathname.split('/').filter(Boolean)[0] ?? null;
const prettyCompany = (s: string | null) => (s ? s.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : null);

export const lever: SiteAdapter = {
  id: 'lever',
  matches: (u) => /(^|\.)lever\.co$/.test(u.hostname) && /^jobs\./.test(u.hostname),
  extractCards(doc, url) {
    const out = new Map<string, JobCard>();
    try {
      const company = text(first(doc, ['.main-header-logo img[alt]', '.main-header-text'])) ?? doc.querySelector('.main-header-logo img')?.getAttribute('alt') ?? prettyCompany(slug(url));
      doc.querySelectorAll<HTMLElement>('.posting').forEach((p) => {
        const a = p.querySelector<HTMLAnchorElement>('a.posting-title, a[href]');
        const href = a?.getAttribute('href');
        const id = href ? ID.exec(href)?.[1] : null;
        if (!a || !id || out.has(id)) return;
        const abse = abs(href, url) ?? url.toString();
        const input = emptyInput('lever', abse);
        input.jobKey = id;
        input.title = text(first(p, ['[data-qa="posting-name"]', 'h5'])) ?? text(a);
        input.company = company;
        const loc = text(p.querySelector('.posting-categories .location, .location'));
        input.location = loc;
        const wp = text(p.querySelector('.workplaceTypes'))?.replace(/[—-]\s*$/, '').trim() ?? null;
        input.workModel = inferWorkModel(wp) ?? inferWorkModel(loc);
        input.employmentType = text(p.querySelector('.commitment'))?.replace(/\s*[/—-]\s*$/, '') ?? null;
        if (!input.title) return;
        out.set(id, { key: stableKey('lever', id, abse), element: p, anchor: p, input });
      });
    } catch { /* graceful */ }
    return [...out.values()];
  },
  extractDetail(doc, url) {
    try {
      const page = first(doc, ['.posting-page', '.content-wrapper.posting-page']);
      if (!page) return null;
      const id = ID.exec(url.pathname)?.[1] ?? null;
      const ld = extractJsonLdJob(doc, url, 'lever');
      const input = ld ?? emptyInput('lever', url.toString());
      input.url = url.toString();
      const head = first(page, ['.posting-headline']);
      input.title = input.title ?? text(first(head ?? page, ['h2', 'h1']));
      input.company = input.company ?? prettyCompany(slug(url));
      const cats = head ?? page;
      input.location = input.location ?? text(cats.querySelector('.location'));
      const wp = text(cats.querySelector('.workplaceTypes'));
      input.workModel = input.workModel ?? inferWorkModel(wp) ?? inferWorkModel(input.location);
      input.employmentType = input.employmentType ?? text(cats.querySelector('.commitment'))?.replace(/\s*[/—-]\s*$/, '') ?? null;
      if (input.description.length < 50) {
        const parts = [...page.querySelectorAll<HTMLElement>('[data-qa="job-description"], .section-wrapper.page-full-width, .section-wrapper')];
        const uniq = parts.filter((e, i) => !parts.some((o, j) => j !== i && o.contains(e)));
        input.description = uniq.map((e) => htmlToText(e)).filter(Boolean).join('\n\n');
      }
      if (!input.title || input.description.length < 50) return null;
      input.applyUrl = input.applyUrl ?? abs(page.querySelector('a.postings-btn[href], a[data-qa="btn-apply"]')?.getAttribute('href'), url) ?? `${url.origin}${url.pathname.replace(/\/apply$/, '')}/apply`;
      input.jobKey = input.jobKey ?? id;
      return { key: stableKey('lever', id, url.toString()), input, anchor: head as HTMLElement | null };
    } catch { return null; }
  },
};
