import { classifyField, isSensitiveLabel, type StdKey } from '../../shared/forms';

type Ctl = HTMLInputElement | HTMLTextAreaElement;
export interface FormField {
  el: Ctl; label: string;
  /** 'standard' = applicant detail we know how to fill; 'question' = open-ended text answered from the bank / AI. */
  kind: 'standard' | 'question'; key: StdKey | null; maxLength: number | null;
}
export interface DetectedForm { fields: FormField[]; standard: FormField[]; questions: FormField[]; }

const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').replace(/[*✱]\s*$/, '').trim();
const textOf = (n: Element | null) => clean(n?.textContent);

/** Accessible name of a control: aria-label → aria-labelledby → <label for> / wrapping label → nearest label-ish text → placeholder. */
export function labelOf(el: Ctl): string {
  const doc = el.ownerDocument;
  const aria = clean(el.getAttribute('aria-label')); if (aria) return aria;
  const by = el.getAttribute('aria-labelledby');
  if (by) { const t = clean(by.split(/\s+/).map((id) => doc.getElementById(id)?.textContent ?? '').join(' ')); if (t) return t; }
  if (el.id) { const l = [...doc.querySelectorAll('label')].find((x) => x.htmlFor === el.id); if (l) { const t = textOf(l); if (t) return t; } }
  const wrap = el.closest('label'); if (wrap) { const c = wrap.cloneNode(true) as HTMLElement; c.querySelectorAll('input,textarea,select').forEach((n) => n.remove()); const t = clean(c.textContent); if (t) return t; }
  // field wrappers (Ashby, Lever, custom widgets): a label / legend / heading-like element within the nearest few ancestors
  for (let p: HTMLElement | null = el.parentElement, i = 0; p && i < 4; p = p.parentElement, i++) {
    const l = p.querySelector('label, legend, [class*="label" i], [class*="question" i], [class*="title" i]');
    if (l && !l.contains(el)) { const t = textOf(l); if (t && t.length <= 600) return t; }
  }
  return clean(el.getAttribute('placeholder')) || clean(el.getAttribute('name')) || clean(el.id);
}

function usable(el: Ctl): boolean {
  if (el.disabled || el.readOnly) return false;
  if (el.closest('[hidden],[aria-hidden="true"],[inert]')) return false;
  // dropdown / autocomplete widgets (React-select style Yes/No questions) take a choice, not free text
  if (el.getAttribute('role') === 'combobox' || el.hasAttribute('aria-haspopup') || /list|both/.test(el.getAttribute('aria-autocomplete') ?? '')) return false;
  const cv = (el as unknown as { checkVisibility?: () => boolean }).checkVisibility; // jsdom has no layout → treated as visible
  if (typeof cv === 'function' && !cv.call(el)) return false;
  if (el.getAttribute('tabindex') === '-1' && !el.closest('form')) return false;
  return true;
}

const TEXTISH = new Set(['', 'text', 'email', 'tel', 'url']);

/** All fillable fields on the page that we know what to do with. Fields that already hold a value are left alone. */
export function findFields(doc: Document): FormField[] {
  const out: FormField[] = [];
  for (const el of doc.querySelectorAll<Ctl>('input, textarea')) {
    const isArea = el instanceof el.ownerDocument.defaultView!.HTMLTextAreaElement;
    const type = isArea ? 'textarea' : (el.getAttribute('type') ?? '').toLowerCase();
    if (!isArea && !TEXTISH.has(type)) continue;
    if (!usable(el) || el.value.trim()) continue;
    if (el.closest('[class*="cookie" i],[id*="cookie" i],[id*="consent" i],[role="search"],[role="dialog"][aria-label*="cookie" i]')) continue;
    const label = labelOf(el);
    if (!label || isSensitiveLabel(label) || isSensitiveLabel(el.getAttribute('name') ?? '')) continue;
    const key = classifyField(label, { type, autocomplete: el.getAttribute('autocomplete') ?? '', name: el.getAttribute('name') ?? '' });
    const maxAttr = Number(el.getAttribute('maxlength')); const maxLength = Number.isFinite(maxAttr) && maxAttr > 0 ? maxAttr : null;
    if (key) { out.push({ el, label, kind: 'standard', key, maxLength }); continue; }
    const question = isArea || label.length >= 30 || /\?\s*$/.test(label);
    if (question && type !== 'email' && type !== 'tel' && type !== 'url' && label.length >= 8) out.push({ el, label, kind: 'question', key: null, maxLength });
  }
  return out;
}

const APPLYISH = /\b(appl(y|ication|icant)|bewerb\w*|başvuru|candidate|resume|cv|lebenslauf|job_app|jobapp|career|karriere)\b/i;

/**
 * Is this page (or frame) a job application form? Needs applicant-detail fields plus an "apply" signal (title/URL/headings/buttons)
 * or a file upload; newsletter, login and plain contact forms are excluded.
 */
export function detectApplicationForm(doc: Document, url: string): DetectedForm | null {
  if (!doc.body || doc.querySelector('input[type="password"]')) return null;
  const fields = findFields(doc);
  if (!fields.length) return null;
  const standard = fields.filter((f) => f.kind === 'standard'); const questions = fields.filter((f) => f.kind === 'question');
  const identity = standard.some((f) => f.key === 'email' || f.key === 'fullName' || f.key === 'firstName');
  const signals = [doc.title, url, ...[...doc.querySelectorAll('h1,h2,button,[type="submit"]')].slice(0, 12).map((e) => e.textContent ?? '')].join(' ');
  const applyish = APPLYISH.test(signals) || !!doc.querySelector('input[type="file"]');
  const ok = applyish && ((standard.length >= 2 && identity) || (questions.length >= 1 && standard.length >= 1));
  return ok ? { fields, standard, questions } : null;
}
