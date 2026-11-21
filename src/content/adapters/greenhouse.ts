import type { SiteAdapter, JobCard } from './types';
import { extractJsonLdJob } from './jsonld';
import { abs, emptyInput, first, htmlToText, inferWorkModel, stableKey, text } from './util';

const HOST = /(^|\.)greenhouse\.io$/;
const JOB_HREF = /\/jobs\/(\d+)|[?&]gh_jid=(\d+)/;
const idOf = (h: string | null | undefined) => { const m = h ? JOB_HREF.exec(h) : null; return m ? m[1] ?? m[2] : null; };
const boardOf = (u: URL) => u.pathname.split('/').filter(Boolean)[0] ?? null;

export const greenhouse: SiteAdapter = {
  id: 'greenhouse',
  matches: (u) => HOST.test(u.hostname),
  extractCards(doc, url) {
    const out = new Map<string, JobCard>();
    try {
      const company = text(first(doc, ['.company-name', '.board-header h1', '.logo img[alt]'])) ?? doc.querySelector('.logo img')?.getAttribute('alt') ?? null;
      const rows = doc.querySelectorAll<HTMLElement>('div.opening, tr.job-post, div.job-post, section.level-0 .opening');
      rows.forEach((row) => {
        const a = row.querySelector<HTMLAnchorElement>('a[href]');
        const href = a?.getAttribute('href');
        const id = idOf(href);
        if (!a || !id || out.has(id)) return;
        const abse = abs(href, url) ?? url.toString();
        const input = emptyInput('greenhouse', abse);
        input.jobKey = id;
        input.title = text(first(a, ['p.body--medium', 'p.body', '.job-title'])) ?? text(a)?.replace(/\s*(New)?$/, '') ?? null;
        const loc = text(first(row, ['.location', 'span.location', 'p.body__secondary', 'td.cell:last-child']));
        input.location = loc;
        input.company = company;
        input.workModel = inferWorkModel(loc);
        if (!input.title) return;
        out.set(id, { key: stableKey('greenhouse', `${boardOf(url) ?? ''}-${id}`, abse), element: row, anchor: row, input });
      });
    } catch { /* graceful */ }
    return [...out.values()];
  },
  extractDetail(doc, url) {
    try {
      const ld = extractJsonLdJob(doc, url, 'greenhouse');
      const id = idOf(url.pathname + url.search);
      const input = ld ?? emptyInput('greenhouse', url.toString());
      input.url = url.toString();
      if (!input.title) input.title = text(first(doc, ['h1.app-title', 'h1.section-header', '.job__title h1', '#header h1', 'h1']));
      if (!input.company) input.company = text(first(doc, ['.company-name', '.job__company'])) ?? doc.querySelector('.logo img')?.getAttribute('alt')?.replace(/^(.*?)\s+(logo|careers)$/i, '$1') ?? null;
      if (!input.location) input.location = text(first(doc, ['.location', '.job__location', '#header .location']));
      if (!input.workModel) input.workModel = inferWorkModel(input.location);
      if (input.description.length < 50) input.description = htmlToText(first(doc, ['#content', '.job__description', '#app_body .content', '.job-post-content']));
      if (!input.title || input.description.length < 50) return null;
      const apply = first<HTMLAnchorElement>(doc, ['a[href*="#app"]', '#apply_button', 'a.btn[href*="apply"]']);
      input.applyUrl = input.applyUrl ?? abs(apply?.getAttribute('href'), url) ?? url.toString();
      input.jobKey = input.jobKey ?? id;
      return { key: stableKey('greenhouse', id ? `${boardOf(url) ?? ''}-${id}` : null, url.toString()), input, anchor: first(doc, ['h1.app-title', 'h1.section-header', '.job__title h1', 'h1']) };
    } catch { return null; }
  },
};
