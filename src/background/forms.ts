import { fillPlaceholders, type FilledAnswer, type FormQuestion } from '../shared/forms';
import { activeModel } from '../shared/settings';
import { HostError, type NativeClient } from './native';
import * as store from './store';

/** The apply page is often a sub-path of the posting URL (…/jobs/123/apply): try the posting URL too. */
export function urlCandidates(url: string | undefined): string[] {
  if (!url) return [];
  try {
    const u = new URL(url); const out = [u.href];
    const stripped = u.pathname.replace(/\/(apply|application|apply-now|bewerben|basvur)\/?$/i, '');
    if (stripped !== u.pathname) out.push(`${u.origin}${stripped}`);
    return out;
  } catch { return []; }
}

const PREAMBLE = /^(sure|certainly|of course|absolutely|here('s| is| are)|okay|ok)\b[^.!?\n]*[:.!]?\s*$/i;
const META: RegExp[] = [
  /\b(based on|according to|as (stated|shown|listed|described) in|as per) (the |your |my )?(provided |attached |given )?(cv|resume|résumé|documents?|notes?|context|instructions?|hints?)\b/i,
  /\b(provided|attached|given) (cv|resume|résumé|documents?|notes?)\b/i,
  /\b(my|the|this|your) (cv|resume|résumé)\b[^.!?]{0,20}\b(lists?|states?|mentions?|shows?|says?|indicates?|notes?|includes?|attached)\b/i,
  /\b(see|refer to|as (listed|seen|noted) (on|in)) (my|the|attached) (cv|resume|résumé)\b/i,
  /\bas (you )?(requested|instructed|asked|specified)\b/i,
  /\b(you|the (user|candidate)) (asked|told|requested|instructed|wanted) (me|us)?\b/i,
  /\b(as an ai|language model|i('m| am) an ai|ai[- ]generated)\b/i,
  /\b(i|we) (have |had )?(filled|filled in|wrote|written|generated|drafted) (this|the|these) (field|form|answer|text)\b/i,
  /\[[^\]]*\]|\{\{[^}]*\}\}/,
  /istediğin(iz)? için|(cv|özgeçmiş)\w* (doldur|ekle)\w*|doldurdum/i,
];
/**
 * Last line of defence against meta-talk in a generated answer (the text goes into the application form verbatim):
 * strips preambles, notes, wrapping quotes/fences and any sentence that talks about the CV, the instructions or the tool.
 * `cleaned` is true when anything had to be removed (the caller then asks the user to review).
 */
export function cleanAnswer(raw: string): { text: string; cleaned: boolean } {
  let t = raw.trim().replace(/^```[a-z]*\n?|\n?```$/g, '').trim();
  const before = t;
  t = t.replace(/^["“„']([\s\S]*)["”“']$/, '$1').trim();
  const lines = t.split('\n').filter((l) => !/^\s*(note|hint|disclaimer|p\.?s\.?)\s*:/i.test(l) && !PREAMBLE.test(l.trim()));
  const paras = lines.join('\n').split(/\n{2,}/).map((p) => p.split(/(?<=[.!?])\s+/).filter((s) => !META.some((re) => re.test(s))).join(' ').trim()).filter(Boolean);
  const text = paras.join('\n\n').trim();
  return { text, cleaned: text !== before.replace(/^["“„']([\s\S]*)["”“']$/, '$1').trim() };
}

/** Cut at a word boundary so the answer never exceeds the field's maxlength. */
export function fit(text: string, max: number | null): string {
  const t = text.trim();
  if (max == null || t.length <= max) return t;
  const cut = t.slice(0, max); const i = cut.lastIndexOf(' ');
  return (i > max * 0.6 ? cut.slice(0, i) : cut).trim();
}

export async function answerQuestions(native: NativeClient, questions: FormQuestion[], tab: { url?: string; title?: string }): Promise<FilledAnswer[]> {
  const [settings, prof, docs, form] = await Promise.all([store.getSettings(), store.getProfile(), store.getDocs(), store.getForm()]);
  if (!settings.acknowledgedPrivacy) throw new HostError('BAD_REQUEST', 'Acknowledge the privacy notice in the extension settings first: your CV and the questions are passed to your AI CLI.');
  if (!docs.baseCv.trim() && !form.answers.length) throw new HostError('BAD_REQUEST', 'Add your base CV (Documents) or answers to the answer bank in the extension settings first.');
  // Which analyzed job is this application for? (match by the tab URL, with and without a trailing /apply)
  let resolved: Awaited<ReturnType<typeof store.findAliasResolved>> = null;
  if (prof) for (const u of urlCandidates(tab.url)) { resolved = await store.findAliasResolved({ jobId: '', url: u, applyUrl: u, title: null, company: null }, settings, prof); if (resolved) break; }
  const job = resolved?.job ?? null;
  const res = await native.request<'answerQuestions'>({
    type: 'answerQuestions', provider: settings.provider, model: activeModel(settings), questions, bank: form.answers, job,
    hint: { title: job?.metadata.title ?? tab.title?.slice(0, 300) ?? null, company: job?.metadata.company ?? null },
    strengths: resolved?.result.strengths.slice(0, 20) ?? [], docs, applicant: form.applicant,
  }, 240_000);
  const byId = new Map(res.result.answers.map((a) => [a.id, a]));
  const ctx = { company: job?.metadata.company ?? null, role: job?.metadata.title ?? null };
  const out: FilledAnswer[] = [];
  for (const q of questions) {
    const a = byId.get(q.id); if (!a || a.skip) continue;
    if (a.bankId) { // bank answers are inserted verbatim (placeholders only), never AI-rewritten
      const entry = form.answers.find((b) => b.id === a.bankId); if (!entry) continue;
      out.push({ id: q.id, answer: fit(fillPlaceholders(entry.answer, ctx), q.maxLength), source: 'bank', bankId: entry.id, needsReview: false });
    } else {
      const c = cleanAnswer(a.answer); if (!c.text) continue;
      out.push({ id: q.id, answer: fit(c.text, q.maxLength), source: 'ai', bankId: null, needsReview: a.needsReview || c.cleaned });
    }
  }
  return out;
}

/** Draft answers to the common questions from the CV (no job context). Returns bank-ready entries for the user to review. */
export async function draftAnswers(native: NativeClient): Promise<import('../shared/forms').AnswerEntry[]> {
  const { COMMON_QUESTIONS } = await import('../shared/forms');
  const docs = await store.getDocs();
  if (!docs.baseCv.trim()) throw new HostError('BAD_REQUEST', 'Add your base CV in the Documents section first.');
  const questions = COMMON_QUESTIONS.map((text, i) => ({ id: `q${i}`, text, maxLength: null, instruction: null }));
  const settings = await store.getSettings();
  if (!settings.acknowledgedPrivacy) throw new HostError('BAD_REQUEST', 'Acknowledge the privacy notice in the extension settings first.');
  const res = await native.request<'answerQuestions'>({ type: 'answerQuestions', provider: settings.provider, model: activeModel(settings), questions, bank: [], job: null, hint: { title: null, company: null }, strengths: [], docs, applicant: (await store.getForm()).applicant }, 300_000);
  const out: import('../shared/forms').AnswerEntry[] = [];
  for (const a of res.result.answers) {
    const i = Number(a.id.slice(1)); const q = COMMON_QUESTIONS[i];
    if (!q || a.skip || !a.answer.trim()) continue;
    out.push({ id: `d${Date.now().toString(36)}${i}`, question: q.replace(/\s*\(write the answer.*$/i, ''), answer: a.answer.trim(), source: 'ai' });
  }
  return out;
}
