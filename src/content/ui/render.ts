import { APP_STAGES, STAGE_ICON, STAGE_LABEL, type AppStage } from '../../shared/stages';
import type { ConvoStep, JobStatus, TailorDoc, TailorOutcome } from '../../shared/messages';
import type { InterviewPrep, JobMatchResult } from '../../shared/schemas';
import { h } from './dom';
import { prepText } from '../../shared/prep';

const LABELS: Record<JobMatchResult['label'], string> = { strong: 'Strong Match', good: 'Good Match', partial: 'Partial Match', weak: 'Weak Match', blocked: 'Blocked by constraint', incompatible: 'Not compatible', insufficient: 'Not enough info' };

export function badgeInfo(s: JobStatus): { cls: string; text: string; title: string } {
  switch (s.state) {
    case 'done': {
      const r = s.result;
      const text = r.overallScore == null ? LABELS.insufficient : `${r.overallScore}% — ${LABELS[r.label]}`;
      return { cls: `s-${r.label === 'insufficient' ? 'weak' : r.label}`, text, title: `Confidence ${Math.round(r.confidence * 100)}%${s.cached ? ' · cached' : ''}` };
    }
    case 'analyzing': return { cls: 's-analyzing', text: s.stage === 'normalizing' ? 'Analyzing…' : 'Matching…', title: 'Analysis in progress' };
    case 'queued': return { cls: 's-queued', text: 'Queued', title: 'Waiting for an analysis slot' };
    case 'failed': return { cls: 's-failed', text: 'Analysis Failed', title: s.message };
    case 'no-profile': return { cls: '', text: 'Set up profile', title: 'Create your profile in the extension settings' };
    case 'preliminary': return { cls: '', text: 'Not Analyzed', title: s.reason };
    default: return { cls: '', text: 'Not Analyzed', title: 'Click to analyze' };
  }
}

const list = (items: string[], empty = 'None') => items.length ? h('ul', {}, items.map((i) => h('li', {}, i))) : h('div', { class: 'mut' }, empty);
const chips = (items: string[], cls: string) => h('div', {}, items.map((i) => h('span', { class: `chip ${cls}` }, i)));

export interface Actions { analyze(force: boolean): void; openSettings(): void; cancel(): void; setApplied(applied: boolean): void; setStage(stage: AppStage | null): void; openJobs(): void; tailor(doc: TailorDoc): void; recruiterMessage(note: string): void; interviewPrep(): void; interviewGuide(interviewer: string): void; setFlag(flag: 'language' | 'notCompatible', value: boolean | null): void }

/** Per-document generation state, owned by the panel (survives re-renders). */
export type DocState = { state: 'idle' } | { state: 'running' } | { state: 'done'; outcome: TailorOutcome } | { state: 'error'; message: string };
export type DocStates = Record<TailorDoc, DocState>;
/** Recruiter-message draft state (only for applied jobs). */
export interface MsgView { st: MsgState; note: string; onNote(v: string): void }
/** Interview-preparation state (only for applied jobs). */
export type PrepState = { state: 'idle' } | { state: 'running' } | { state: 'done'; prep: InterviewPrep } | { state: 'error'; message: string };
export type MsgState = { state: 'idle' } | { state: 'running' } | { state: 'done'; text: string } | { state: 'error'; message: string };

/** Result body used by both the badge popover (compact) and the side panel (full). */
export function statusBody(s: JobStatus, a: Actions, full: boolean, docs?: DocStates, msg?: MsgView, prep?: PrepState, profileName?: string): HTMLElement {
  const root = h('div');
  const info = badgeInfo(s);
  if (profileName) root.append(h('div', { class: 'profile-label' }, `Profile: ${profileName}`));
  if (s.state !== 'done') {
    root.append(h('div', { class: 'score' }, h('span', { class: 'lab' }, info.text)));
    if (s.state === 'failed') root.append(h('div', { class: 'alert', role: 'alert' }, s.message), h('div', { class: 'row' }, h('button', { class: 'btn pri', onclick: () => a.analyze(true) }, 'Retry')));
    else if (s.state === 'no-profile') root.append(h('p', {}, 'Add your profile to get compatibility scores.'), h('button', { class: 'btn pri', onclick: a.openSettings }, 'Open settings'));
    else if (s.state === 'preliminary') root.append(h('p', { class: 'mut' }, s.reason), ...(full ? [h('div', { class: 'row' }, h('button', { class: 'btn pri', onclick: () => a.analyze(false) }, 'Analyze'))] : []));
    else if (s.state === 'not-analyzed') root.append(h('div', { class: 'row' }, h('button', { class: 'btn pri', onclick: () => a.analyze(false) }, 'Analyze this job')));
    else root.append(h('div', { class: 'row' }, h('button', { class: 'btn', onclick: a.cancel }, 'Cancel')));
    return root;
  }
  const r = s.result;
  const cls = `s-${r.label === 'insufficient' ? 'weak' : r.label}`;
  root.className = cls;
  root.append(h('div', { class: 'score', 'aria-live': 'polite' },
    h('span', { class: 'num' }, r.overallScore == null ? '—' : `${r.overallScore}`), h('span', { class: 'lab' }, LABELS[r.label]),
    h('span', { class: 'mut' }, `confidence ${Math.round(r.confidence * 100)}%`)));
  if (full) root.append(flagsBox(s.flags, a));
  if (r.capped) root.append(h('div', { class: 'mut' }, `Raw score ${r.rawScore} capped due to a hard constraint.`));
  if (r.hardConstraintViolations.length) root.append(h('div', { class: 'alert', role: 'alert' }, h('strong', {}, 'Hard constraints'), list(r.hardConstraintViolations)));
  if (full) {
    root.append(h('h4', {}, 'Breakdown'));
    for (const [k, v] of Object.entries(r.categories)) {
      root.append(h('div', { class: 'bar' }, h('span', {}, k[0].toUpperCase() + k.slice(1)),
        h('div', { class: 'track', role: 'progressbar', 'aria-valuenow': String(v ?? 0), 'aria-valuemin': '0', 'aria-valuemax': '100' }, h('div', { class: 'fill', style: `width:${v ?? 0}%` })),
        h('span', { class: 'mut' }, v == null ? 'n/a' : `${v}`)));
    }
    if (Object.keys(r.weightsUsed).length < 5) root.append(h('div', { class: 'mut' }, 'n/a = not enough information; weights were redistributed, not penalised.'));
  }
  root.append(h('h4', {}, 'Strengths'), list(r.strengths.slice(0, full ? 8 : 3)));
  if (r.missingRequirements.length || full) root.append(h('h4', {}, 'Missing requirements'), full ? chips(r.missingRequirements, 'gap') : list(r.missingRequirements.slice(0, 4)));
  if (full) {
    root.append(h('h4', {}, 'Matched'), chips(r.matchedRequirements, 'ok'));
    if (r.partialMatches.length) root.append(h('h4', {}, 'Partial'), chips(r.partialMatches, 'part'));
    if (r.insufficientInfo.length) root.append(h('h4', {}, 'Insufficient information'), chips(r.insufficientInfo, ''));
    if (r.improvements?.length) root.append(h('h4', {}, 'Improvements (soft skills to add to your CV)'), chips(r.improvements, 'part'));
    if (r.concerns.length) root.append(h('h4', {}, 'Concerns'), list(r.concerns));
  }
  root.append(h('h4', {}, 'Summary'), h('div', {}, r.explanation));
  if (full) root.append(jobInfo(s.job), h('div', { class: 'mut', style: 'margin-top:8px' }, `Analyzed ${new Date(r.analyzedAt).toLocaleString()}${s.cached ? ' (cached)' : ''}`),
    h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => a.analyze(true) }, 'Reanalyze'),
      h('button', { class: `btn ${s.applied ? 'pri' : ''}`, 'aria-pressed': String(s.applied), onclick: () => a.setApplied(!s.applied) }, s.applied ? 'Applied ✓ (undo)' : 'Mark as applied'),
      h('button', { class: 'btn', onclick: a.openJobs }, 'All analyzed jobs')));
  if (full && s.applied) root.append(h('h4', {}, 'Application status'), h('div', { class: 'row', role: 'group', 'aria-label': 'Application status' },
    ...APP_STAGES.map((st) => h('button', { class: `btn ${s.stage === st ? 'pri' : ''}`, 'aria-pressed': String(s.stage === st), title: s.stage === st ? 'Click again to clear' : `Mark as ${STAGE_LABEL[st].toLowerCase()}`, onclick: (e: Event) => { if (st === 'invited' && s.stage !== 'invited') invitedForm((e.currentTarget as HTMLElement).parentElement!, a); else a.setStage(s.stage === st ? null : st); } }, `${STAGE_ICON[st]} ${STAGE_LABEL[st]}`))));
  if (full && docs) root.append(docsSection(docs, a));
  if (full && prep && s.applied) root.append(prepSection(prep, a));
  if (full && msg && s.applied) root.append(recruiterSection(msg, a));
  return root;
}

/** "Interview preparation": what to watch for, how to prepare, keywords. Generated on demand and saved locally. */
function prepSection(p: PrepState, a: Actions): HTMLElement {
  const root = h('div', {}, h('h4', {}, 'Interview preparation'),
    h('button', { class: 'btn pri', disabled: p.state === 'running', onclick: () => a.interviewPrep() }, p.state === 'running' ? 'Preparing…' : p.state === 'done' ? 'Regenerate interview prep' : 'Interview prep'));
  if (p.state === 'error') root.append(h('div', { class: 'alert', role: 'alert' }, p.message));
  if (p.state === 'done') {
    const pr = p.prep;
    root.append(h('h4', {}, 'What to pay attention to'), list(pr.attentionPoints), h('h4', {}, 'How to prepare'), list(pr.preparationTips), h('h4', {}, 'Keywords'), chips(pr.keywords, 'ok'),
      h('button', { class: 'btn', style: 'margin-top:6px', onclick: () => { void navigator.clipboard?.writeText(prepText(pr)); } }, 'Copy'));
  }
  return root;
}

/** "Recruiter message": drafts the note to send after applying. Shown for review/copy only; nothing is sent. */
function recruiterSection(v: MsgView, a: Actions): HTMLElement {
  const m = v.st;
  const root = h('div', {}, h('h4', {}, 'Message to the recruiter'),
    h('textarea', { rows: '3', placeholder: 'Optional: tell me what to emphasize or how to write it (e.g. mention my Kubernetes work, keep it shorter)…', 'aria-label': 'Note for the recruiter message', style: 'width:100%;box-sizing:border-box;margin:4px 0', oninput: (e: Event) => v.onNote((e.target as HTMLTextAreaElement).value) }, v.note),
    h('button', { class: 'btn pri', disabled: m.state === 'running', onclick: () => a.recruiterMessage(v.note) }, m.state === 'running' ? 'Writing message…' : m.state === 'done' ? 'Regenerate message' : 'Generate recruiter message'));
  if (m.state === 'error') root.append(h('div', { class: 'alert', role: 'alert' }, m.message));
  if (m.state === 'done') {
    const ta = h('textarea', { readonly: 'true', rows: '14', 'aria-label': 'Recruiter message', style: 'width:100%;margin-top:6px;box-sizing:border-box' }) as HTMLTextAreaElement;
    ta.value = m.text;
    root.append(ta, h('div', { class: 'mut' }, 'Replace [Name] with the recruiter’s name. Nothing is sent automatically.'),
      h('button', { class: 'btn', onclick: () => { void navigator.clipboard?.writeText(m.text); } }, 'Copy'));
  }
  return root;
}

/** Per-job flags: "requires a language I don't speak" (detected from the posting, overridable) and NotCompatibl (manual). */
function flagsBox(f: import('../../shared/flags').JobFlags, a: Actions): HTMLElement {
  const lang = f.language; const auto = lang.detected.length > 0;
  return h('div', { class: 'flags', style: 'margin:8px 0;padding:8px 10px;border:1px solid var(--bd);border-radius:8px;background:var(--card)' },
    h('label', { style: 'display:flex;gap:6px;align-items:flex-start;cursor:pointer' },
      h('input', { type: 'checkbox', checked: lang.active, 'aria-label': 'Requires a language I do not speak', onchange: (e: Event) => { const on = (e.target as HTMLInputElement).checked; a.setFlag('language', on === auto ? null : on); } }),
      h('span', {}, 'Requires a language I don’t speak',
        h('span', { class: 'mut', style: 'display:block' }, auto ? `Detected in the posting: ${lang.detected.join(', ')}` : 'Nothing detected in the posting'),
        lang.override != null && h('span', { class: 'mut', style: 'display:block' }, `Set by you. `, h('a', { href: '#', onclick: (e: Event) => { e.preventDefault(); a.setFlag('language', null); } }, 'Back to automatic')))),
    h('label', { style: 'display:flex;gap:6px;align-items:center;cursor:pointer;margin-top:6px' },
      h('input', { type: 'checkbox', checked: f.notCompatible, 'aria-label': 'NotCompatibl: mark this job as not compatible', onchange: (e: Event) => a.setFlag('notCompatible', (e.target as HTMLInputElement).checked) }),
      h('span', {}, 'NotCompatibl — mark as not compatible')));
}

const DOC_LABEL: Record<TailorDoc, { btn: string; busy: string }> = { cv: { btn: 'Improve CV', busy: 'Improving CV…' }, coverLetter: { btn: 'Improve cover letter', busy: 'Writing cover letter…' } };

/** "Improve CV" / "Improve cover letter": generate job-specific documents; shows what changed and where the files are. */
function docsSection(docs: DocStates, a: Actions): HTMLElement {
  const root = h('div', {}, h('h4', {}, 'Tailor documents for this job'),
    h('div', { class: 'row', style: 'margin-top:4px' }, ...(['cv', 'coverLetter'] as TailorDoc[]).map((d) =>
      h('button', { class: 'btn pri', disabled: docs[d].state === 'running', onclick: () => a.tailor(d) }, docs[d].state === 'running' ? DOC_LABEL[d].busy : DOC_LABEL[d].btn))));
  for (const d of ['cv', 'coverLetter'] as TailorDoc[]) {
    const st = docs[d];
    if (st.state === 'error') root.append(h('div', { class: 'alert', role: 'alert' }, st.message));
    if (st.state !== 'done') continue;
    const o = st.outcome; const review = o.changes.filter((c) => c.needsReview);
    root.append(h('div', { role: 'status' }, h('strong', {}, `${d === 'cv' ? 'CV' : 'Cover letter'} saved${o.pages != null ? ` (PDF, ${o.pages} page${o.pages === 1 ? '' : 's'})` : ''}`), h('div', { class: 'mut', style: 'word-break:break-all' }, o.files.join('\n'))));
    if (o.pdfError) root.append(h('div', { class: 'alert', role: 'alert' }, o.pdfError));
    if (d === 'cv' && o.pages != null && o.pages > 1) root.append(h('div', { class: 'alert', role: 'alert' }, `The CV is ${o.pages} pages (your original is 1). Shorten it or rerun.`));
    if (review.length) root.append(h('div', { class: 'alert', role: 'alert' }, h('strong', {}, 'Please verify (inferred, not literally in your CV)'), list(review.map((c) => c.after))));
    if (o.changes.length) root.append(h('details', {}, h('summary', {}, `${o.changes.length} CV changes`), list(o.changes.map((c) => `${c.kind}: ${c.after}`))));
    if (o.highlights.length) root.append(h('details', {}, h('summary', {}, 'Emphasized in the letter'), list(o.highlights)));
    if (o.notClaimed.length) root.append(h('details', {}, h('summary', {}, `Not claimed — no support in your CV (${o.notClaimed.length})`), list(o.notClaimed)));
  }
  return root;
}

function jobInfo(j: import('../../shared/schemas').NormalizedJob): HTMLElement {
  const dl = h('dl');
  const add = (k: string, v: string | null | undefined) => v && dl.append(h('dt', {}, k), h('dd', {}, v));
  add('Title', j.metadata.title); add('Company', j.metadata.company);
  add('Location', [j.location.city, j.location.country].filter(Boolean).join(', ') || null); add('Work model', j.location.workModel === 'unknown' ? null : j.location.workModel);
  add('Seniority', j.metadata.seniority); add('Type', j.metadata.employmentType);
  const c = j.compensation;
  add('Salary', c.minimum != null || c.maximum != null ? `${c.minimum ?? '?'}–${c.maximum ?? '?'} ${c.currency ?? ''} ${c.period ? `/ ${c.period}` : ''}` : null);
  add('Extraction confidence', `${Math.round(j.confidence * 100)}%`);
  return h('details', {}, h('summary', {}, 'Structured job information'), dl,
    h('h4', {}, 'Must have'), list(j.requirements.mustHave.map((r) => `${r.text}${r.explicit ? '' : ' (inferred)'}`)),
    h('h4', {}, 'Nice to have'), list(j.requirements.niceToHave.map((r) => `${r.text}${r.explicit ? '' : ' (inferred)'}`)),
    h('h4', {}, 'Responsibilities'), list(j.responsibilities));
}

const fmt = (n: number) => n.toLocaleString('en-US');
export function totalUsage(steps: ConvoStep[]) {
  const t = { input: 0, output: 0, cacheRead: 0, cacheCreation: 0, cost: 0, hasCost: false, reported: 0 };
  for (const s of steps) if (s.usage) {
    t.reported++; t.input += s.usage.inputTokens; t.output += s.usage.outputTokens; t.cacheRead += s.usage.cacheReadTokens; t.cacheCreation += s.usage.cacheCreationTokens;
    if (s.usage.costUsd != null) { t.cost += s.usage.costUsd; t.hasCost = true; }
  }
  return t;
}

/** "Show conversation": what was sent to / returned by the AI CLI, plus total token usage. */
export function convoView(steps: ConvoStep[], expanded: Set<string>, rerender: () => void): HTMLElement {
  const root = h('div');
  if (!steps.length) return h('div', {}, h('p', { class: 'mut' }, 'No AI conversation recorded for this job in this browser session (results served from cache make no AI call). Use Reanalyze to run it again.'));
  const t = totalUsage(steps);
  const total = t.input + t.output + t.cacheRead + t.cacheCreation;
  root.append(h('div', { class: 'alert', style: 'color:var(--fg);border-color:var(--bd);background:var(--card)', 'aria-live': 'polite' },
    h('strong', {}, `Total tokens: ${t.reported ? fmt(total) : '—'}`),
    h('div', { class: 'mut' }, t.reported ? `in ${fmt(t.input)} · out ${fmt(t.output)} · cache read ${fmt(t.cacheRead)} · cache write ${fmt(t.cacheCreation)}${t.hasCost ? ` · ≈ $${t.cost.toFixed(4)}` : ''}` : 'Token usage not reported by this provider.')));
  for (const s of steps) {
    const label = s.stage === 'normalize' ? '1 · Extract job → structured data' : '2 · Compare job with your profile';
    const u = s.usage;
    root.append(h('h4', {}, label),
      h('div', { class: 'mut' }, `${s.provider}${s.model ? ` (${s.model})` : ''} · ${s.status === 'running' ? 'waiting for response…' : s.status === 'error' ? `failed: ${s.error}` : `${((s.durationMs ?? 0) / 1000).toFixed(1)} s`}${u ? ` · ${fmt(u.inputTokens + u.outputTokens + u.cacheReadTokens + u.cacheCreationTokens)} tokens` : ''}`),
      block(`${s.stage}-p`, '→ Sent to the model', s.prompt ?? '(not sent yet)', expanded, rerender),
      block(`${s.stage}-r`, '← Returned by the model', s.response ?? (s.status === 'running' ? '(waiting…)' : '(no output)'), expanded, rerender));
  }
  root.append(h('p', { class: 'mut' }, 'Kept only in this browser session (not written to disk).'));
  return root;
}
function block(id: string, title: string, text: string, expanded: Set<string>, _rerender: () => void): HTMLElement {
  return h('details', { open: expanded.has(id), ontoggle: (e: Event) => { const d = e.target as HTMLDetailsElement; if (d.open) expanded.add(id); else expanded.delete(id); } },
    h('summary', {}, `${title} (${fmt(text.length)} chars)`), h('pre', { class: 'pre' }, text));
}

/** Replaces the status buttons with a small form asking who interviews (default Recruiter); optionally builds the interview PDF. */
function invitedForm(group: HTMLElement, a: Actions): void {
  const input = h('input', { type: 'text', value: 'Recruiter', 'aria-label': 'Interviewer title', maxlength: '100', style: 'width:100%;box-sizing:border-box;margin:4px 0' }) as HTMLInputElement;
  const title = () => input.value.trim() || 'Recruiter';
  const orig = [...group.childNodes];
  const done = (msg: string) => group.replaceChildren(h('div', { class: 'mut' }, msg));
  group.replaceChildren(h('div', {}, h('div', {}, 'Who will interview you? (title)'), input,
    h('div', { class: 'row' },
      h('button', { class: 'btn pri', onclick: () => { a.setStage('invited'); a.interviewGuide(title()); done('Invited ✓ · preparing the interview PDF (see the Jobs page / toolbar badge)…'); } }, 'Invited + prepare PDF'),
      h('button', { class: 'btn', onclick: () => { a.setStage('invited'); done('Invited ✓'); } }, 'Invited only'),
      h('button', { class: 'btn', onclick: () => group.replaceChildren(...orig) }, 'Cancel'))));
}
