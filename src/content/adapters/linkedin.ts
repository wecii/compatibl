import type { JobCard, DetailJob, SiteAdapter } from './types';
import { abs, emptyInput, first, htmlToText, inferWorkModel, stableKey, text } from './util';

// A job link is either /jobs/view/<id> (classic) or any link carrying ?currentJobId=<id> (new search-results layout: cards switch the detail pane).
const ID_RE = /\/jobs\/view\/(?:[^/?#]*-)?(\d{5,})|[?&]currentJobId=(\d{5,})/;
const idFromHref = (h: string | null | undefined) => { const m = h ? ID_RE.exec(h) : null; return m ? m[1] ?? m[2] ?? null : null; };
const JOB_LINK = 'a[href*="/jobs/view/"], a[href*="currentJobId="]';

function cardId(el: HTMLElement): string | null {
  if (el.matches(CK_CARD)) return idFromCard(el);
  const d = el.getAttribute('data-occludable-job-id') ?? el.getAttribute('data-job-id') ?? el.querySelector('[data-job-id]')?.getAttribute('data-job-id');
  if (d && /^\d+$/.test(d)) return d;
  const urn = el.getAttribute('data-entity-urn')?.match(/(\d{5,})$/);
  if (urn) return urn[1];
  return idFromHref(el.querySelector<HTMLAnchorElement>(JOB_LINK)?.getAttribute('href'));
}

type RawCard = { id: string; element: HTMLElement; input: ReturnType<typeof emptyInput> };
const CK_CARD = '[componentkey^="job-card-component-ref"]';

/** Job id of a card element: componentkey digits → job link inside → id-looking reference anywhere in its markup. */
function idFromCard(el: Element): string | null {
  const ck = /(\d{8,})/.exec(el.getAttribute('componentkey') ?? '')?.[1];
  if (ck) return ck;
  const link = el.querySelector(JOB_LINK);
  const fromLink = link ? idFromHref(link.getAttribute('href')) : null;
  if (fromLink) return fromLink;
  return /(?:jobPosting\w*|currentJobId|jobs\/view)\D{0,4}(\d{8,})/.exec(el.outerHTML)?.[1] ?? null;
}

/** Visible text fragments of a card (leaf elements), de-duplicated (LinkedIn repeats the title for a11y). */
function describeCard(el: HTMLElement, id: string, a: Element | null): RawCard | null {
  const parts: string[] = [];
  el.querySelectorAll('*').forEach((n) => {
    if (n.children.length === 0 && !['SCRIPT', 'STYLE', 'svg', 'path'].includes(n.tagName)) {
      const t = (n.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (t && !/^(dismiss|promoted|viewed|easy apply|actively recruiting|be an early applicant)\b/i.test(t) && !parts.includes(t)) parts.push(t);
    }
  });
  const link = a ?? el.querySelector(JOB_LINK);
  const title = ((link?.getAttribute('aria-label') ?? '') || text(link) || parts[0] || '').replace(/\s+with verification$/i, '').trim();
  if (!title || /\?\s*$/.test(title)) return null;
  const rest = parts.filter((t) => t !== title && !title.includes(t) && !t.includes(title));
  const input = emptyInput('linkedin', `https://www.linkedin.com/jobs/view/${id}/`);
  input.jobKey = id; input.title = title;
  input.company = rest[0] ?? null;
  input.location = rest[1] ?? null;
  input.workModel = inferWorkModel(rest.slice(1, 4).join(' | '));
  return { id, element: el, input };
}

/**
 * Class-name-independent detection (LinkedIn ships obfuscated/changing classes).
 *  1. cards marked with componentkey="job-card-component-ref-…" (current search-results layout)
 *  2. otherwise every job link (/jobs/view/<id> or ?currentJobId=<id>); its card is the highest ancestor holding exactly one job id.
 */
function anchorCards(doc: Document): RawCard[] {
  const out = new Map<string, RawCard>();
  for (const el of doc.querySelectorAll<HTMLElement>(CK_CARD)) {
    if (el.closest('[data-jm-badge],[data-jm-panel],[data-jm-list]')) continue;
    const id = idFromCard(el);
    if (!id || out.has(id)) continue;
    const c = describeCard(el, id, null); if (c) out.set(id, c);
  }
  const idsIn = (el: Element) => new Set([...el.querySelectorAll(JOB_LINK)].map((a) => idFromHref(a.getAttribute('href'))).filter(Boolean));
  for (const a of doc.querySelectorAll<HTMLAnchorElement>(JOB_LINK)) {
    const id = idFromHref(a.getAttribute('href'));
    if (!id || out.has(id)) continue;
    if (a.closest('[data-jm-badge],[data-jm-panel],[data-jm-list]')) continue;
    let el: HTMLElement = a;
    for (let i = 0; i < 8; i++) {
      const parent = el.parentElement;
      if (!parent || parent === doc.body || parent.tagName === 'MAIN' || parent.tagName === 'UL' || parent.tagName === 'OL') break;
      if (idsIn(parent).size > 1) break;
      el = parent;
    }
    if (el === a) el = a.parentElement ?? a;
    const c = describeCard(el, id, a); if (c) out.set(id, c);
  }
  return [...out.values()];
}

/** Class-independent description lookup: the container that follows the "About the job" heading (any locale-agnostic fallback: longest text block under #job-details-like markers). */
function fallbackDescription(doc: Document): HTMLElement | null {
  const heads = [...doc.querySelectorAll<HTMLElement>('h1,h2,h3,h4,span,p,div')].filter((e) => e.children.length === 0 && /^(about the job|job description|iş hakkında|iş tanımı|ilan hakkında|über die stelle|à propos de l.offre)$/i.test((e.textContent ?? '').trim()));
  for (const h of heads) {
    if (h.closest('[data-jm-badge],[data-jm-panel],[data-jm-list]')) continue;
    let el: HTMLElement | null = h;
    for (let i = 0; i < 6 && el; i++) {
      const parent: HTMLElement | null = el.parentElement;
      if (!parent || parent === doc.body || parent.tagName === 'MAIN') break;
      el = parent;
      if ((el.textContent ?? '').trim().length >= 300) return el;
    }
  }
  return null;
}

/** "Title | Company | LinkedIn" (or "Company hiring Title in City | LinkedIn") from the tab title. */
function titleFromDocTitle(doc: Document): { title: string | null; company: string | null } {
  const t = (doc.title ?? '').replace(/^\(\d+\)\s*/, '').replace(/\s*\|\s*LinkedIn\s*$/i, '').trim();
  const parts = t.split(/\s+\|\s+/);
  if (parts.length >= 2) return { title: parts[0] || null, company: parts[1] || null };
  return { title: t || null, company: null };
}

const CARD_SELS = ['li[data-occludable-job-id]', 'div[data-job-id]', 'li.jobs-search-results__list-item', 'div.job-card-container', 'div.base-card.job-search-card', 'li.scaffold-layout__list-item'];

export const linkedin: SiteAdapter = {
  id: 'linkedin',
  matches: (u) => /(^|\.)linkedin\.com$/.test(u.hostname) && u.pathname.startsWith('/jobs'),
  /** LinkedIn virtualizes its result list: placeholders already carry the job id before the card content renders. */
  listKeys(doc) {
    const ids = new Set<string>();
    doc.querySelectorAll<HTMLElement>(`[data-occludable-job-id],[data-job-id],[data-entity-urn*="jobPosting"],${CK_CARD}`).forEach((e) => { const id = cardId(e); if (id) ids.add(id); });
    doc.querySelectorAll<HTMLAnchorElement>(JOB_LINK).forEach((a) => { const id = idFromHref(a.getAttribute('href')); if (id) ids.add(id); });
    return [...ids].map((id) => `linkedin:${id}`);
  },
  extractCards(doc, url) {
    const seen = new Map<string, JobCard>();
    const add = (el: HTMLElement) => {
      const id = cardId(el);
      if (!id || seen.has(id)) return;
      const link = el.querySelector<HTMLAnchorElement>('a[href*="/jobs/view/"]');
      const titleEl = first(el, ['a.job-card-list__title', 'a.job-card-container__link', '.base-search-card__title', 'a[href*="/jobs/view/"] strong', 'a[href*="/jobs/view/"]']);
      const title = (titleEl?.getAttribute('aria-label') ?? text(titleEl))?.replace(/\s+with verification$/i, '').trim() || null;
      if (!title) return;
      const input = emptyInput('linkedin', `https://www.linkedin.com/jobs/view/${id}/`);
      input.jobKey = id;
      input.title = title;
      input.company = text(first(el, ['.artdeco-entity-lockup__subtitle', '.job-card-container__primary-description', '.base-search-card__subtitle', 'h4']));
      input.location = text(first(el, ['.job-card-container__metadata-wrapper li', '.artdeco-entity-lockup__caption', '.job-search-card__location', '.job-card-container__metadata-item']));
      input.workModel = inferWorkModel(input.location);
      input.salaryText = text(first(el, ['.job-card-container__salary-info', '.job-search-card__salary-info']));
      void link; void url;
      seen.set(id, { key: stableKey('linkedin', id, input.url), element: el, anchor: titleEl?.closest<HTMLElement>('div,li') ?? el, input });
    };
    try {
      for (const s of CARD_SELS) doc.querySelectorAll<HTMLElement>(s).forEach(add);
      anchorCards(doc).forEach((c) => { if (!seen.has(c.id)) seen.set(c.id, { key: stableKey('linkedin', c.id, c.input.url), element: c.element, anchor: c.element, input: c.input }); });
    } catch { /* fail gracefully */ }
    return [...seen.values()];
  },
  extractDetail(doc, url) {
    try {
      const pane = first(doc, ['.jobs-search__job-details--container', '.jobs-search__job-details', '.jobs-details', '.job-view-layout', '.details-pane__content', 'main']) ?? doc.body;
      const descEl = first(pane, ['.jobs-description__content', '.jobs-box__html-content', '#job-details', '.show-more-less-html__markup', '.description__text', '[class*="jobs-description"]', '[data-testid="expandable-text-box"]', '[componentkey*="JobDetails"]']) ?? first(doc, ['#job-details', '[class*="jobs-description"]', '[data-testid="expandable-text-box"]']);
      let description = htmlToText(descEl);
      if (description.length < 50) {
        const fb = fallbackDescription(doc);
        if (fb) description = htmlToText(fb).replace(/^(about the job|job description|iş hakkında|iş tanımı|ilan hakkında)\s*/i, '');
      }
      if (description.length < 50) return null;
      const id = url.searchParams.get('currentJobId') ?? idFromHref(url.pathname) ?? pane.querySelector('[data-job-id]')?.getAttribute('data-job-id') ?? idFromHref(first(pane, ['a[href*="/jobs/view/"]'])?.getAttribute('href'));
      // Title candidates in priority order. NEVER fall back to a bare h2: LinkedIn puts widgets such as
      // "Are these search results helpful?" in h2s. Links are restricted to THIS job's id (the left list holds other jobs).
      const clean = (t: string | null | undefined) => t?.replace(/\s+with verification$/i, '').replace(/\s+/g, ' ').trim() || null;
      const plausible = (t: string | null) => !!t && t.length <= 200 && !/\?\s*$/.test(t);
      const candidates: (HTMLElement | null)[] = [
        first(pane, ['.job-details-jobs-unified-top-card__job-title', '.jobs-unified-top-card__job-title', '.top-card-layout__title']),
        ...(id ? [...pane.querySelectorAll<HTMLElement>(`a[href*="/jobs/view/${id}"]`)] : []),
        first(pane, ['h1']),
      ];
      let titleEl: HTMLElement | null = null; let title: string | null = null;
      for (const c of candidates) { const t = clean(c ? (text(c) ?? c.getAttribute('aria-label')) : null); if (plausible(t)) { titleEl = c; title = t; break; } }
      const dt = titleFromDocTitle(doc);
      if (!title && plausible(dt.title)) title = dt.title;
      const input = emptyInput('linkedin', id ? `https://www.linkedin.com/jobs/view/${id}/` : url.toString());
      input.jobKey = id;
      input.title = title;
      if (!input.title) return null;
      input.company = text(first(pane, ['.job-details-jobs-unified-top-card__company-name', '.jobs-unified-top-card__company-name', '.topcard__org-name-link', '.top-card-layout__card a[href*="/company/"]', 'a[href*="/company/"]'])) ?? dt.company;
      const meta = text(first(pane, ['.job-details-jobs-unified-top-card__primary-description-container', '.jobs-unified-top-card__primary-description', '.topcard__flavor--bullet']));
      input.location = meta?.split('·')[0]?.trim() || null;
      const prefs = [...pane.querySelectorAll('.job-details-fit-level-preferences button, .job-details-preferences-and-skills__pill, .job-criteria__text')].map((e) => text(e) ?? '').join(' | ');
      input.workModel = inferWorkModel(prefs) ?? inferWorkModel(input.location);
      input.employmentType = /\b(full[- ]time|part[- ]time|contract|internship|temporary)\b/i.exec(prefs)?.[1] ?? null;
      input.seniority = /\b(internship|entry level|associate|mid-senior level|director|executive)\b/i.exec(prefs)?.[1] ?? null;
      input.salaryText = /[$€£]\s?\d[\d,.]*[kK]?(\s?[-–/]\s?[$€£]?\s?\d[\d,.]*[kK]?)?/.exec(prefs)?.[0] ?? null;
      input.applyUrl = abs(first<HTMLAnchorElement>(pane, ['a.jobs-apply-button[href]', 'a[href*="/jobs/view/"][href*="apply"]'])?.getAttribute('href'), url);
      input.description = description;
      return { key: stableKey('linkedin', id, input.url), input, anchor: titleEl ?? null };
    } catch { return null; }
  },
};
