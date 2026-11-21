import type { JobStatus } from '../../shared/messages';
import type { JobMatchResult } from '../../shared/schemas';
import { h } from './dom';

const LABELS: Record<JobMatchResult['label'], string> = { strong: 'Strong Match', good: 'Good Match', partial: 'Partial Match', weak: 'Weak Match', blocked: 'Blocked by constraint', insufficient: 'Not enough info' };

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

export interface Actions { analyze(force: boolean): void; openSettings(): void; cancel(): void }

/** Result body used by both the badge popover (compact) and the side panel (full). */
export function statusBody(s: JobStatus, a: Actions, full: boolean): HTMLElement {
  const root = h('div');
  const info = badgeInfo(s);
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
    if (r.concerns.length) root.append(h('h4', {}, 'Concerns'), list(r.concerns));
  }
  root.append(h('h4', {}, 'Summary'), h('div', {}, r.explanation));
  if (full) root.append(jobInfo(s.job), h('div', { class: 'mut', style: 'margin-top:8px' }, `Analyzed ${new Date(r.analyzedAt).toLocaleString()}${s.cached ? ' (cached)' : ''}`),
    h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => a.analyze(true) }, 'Reanalyze')));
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
