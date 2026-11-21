import type { BgRequest, BgResponse } from '../../shared/messages';
import { JUDGMENT_KEYS, type FilledAnswer, type FormQuestion } from '../../shared/forms';
import { CSS } from '../ui/styles';
import { h } from '../ui/dom';
import { detectApplicationForm, type FormField } from './detect';
import { fillField, undoFill, type FillRecord } from './fill';

type Send = <T = unknown>(req: BgRequest) => Promise<BgResponse<T>>;
export interface AssistEnv { doc: Document; getUrl(): URL; send: Send; openSettings(): void; debounceMs?: number; /** consulted once, when the first form is found (keeps ad/tracking frames from messaging the background) */ enabled?: () => Promise<boolean> }

const TOOL_CSS = `
.t{margin:4px 0 8px;font-size:12px}.t .row{display:flex;gap:6px;margin:0;align-items:center;flex-wrap:wrap}
.t .btn{font-size:12px;padding:3px 10px}.t input{flex:1;min-width:160px;padding:4px 8px;border:1px solid var(--bd);border-radius:8px;background:var(--bg);color:var(--fg);font:inherit}
.t .st{margin-top:4px;color:var(--mut)}.t .st.err{color:var(--bad)}.t .st.warn{color:var(--warn)}`;

/** One "fill this field" control next to an open-ended question: optional instruction → bank answer / AI draft → straight into the field. */
class FieldTool {
  readonly host: HTMLElement; private root: HTMLElement;
  private rec: FillRecord | null = null;
  private ans: FilledAnswer | null = null;
  private busy = false; private open = false; private saved = false;
  private instruction = '';
  private msg: { kind: 'info' | 'err' | 'warn'; text: string } | null = null;

  constructor(readonly field: FormField, private env: AssistEnv) {
    this.host = h('div', { 'data-jm-field': '' }); this.host.style.cssText = 'display:block';
    const sr = this.host.attachShadow({ mode: 'open' });
    this.root = h('div', { class: 'root' }); sr.append(h('style', {}, CSS + TOOL_CSS), this.root);
    this.render();
  }
  get isBusy() { return this.busy; }

  private render() {
    const focusInput = this.open && !this.busy;
    const input = h('input', { type: 'text', placeholder: 'Optional hint, e.g. use my Metavest experience from the CV', 'aria-label': 'Instruction for this field', value: this.instruction, maxlength: '500',
      oninput: (e: Event) => { this.instruction = (e.target as HTMLInputElement).value; },
      onkeydown: (e: Event) => { const k = e as KeyboardEvent; k.stopPropagation(); if (k.key === 'Enter') { k.preventDefault(); void this.run(); } else if (k.key === 'Escape') { this.open = false; this.render(); } } });
    // pages bind keyboard shortcuts (and form submit on Enter): keep our typing to ourselves
    for (const t of ['keyup', 'keypress']) input.addEventListener(t, (e) => e.stopPropagation());
    this.root.replaceChildren(h('div', { class: 't' },
      h('div', { class: 'row' },
        h('button', { class: 'btn pri', type: 'button', disabled: this.busy, onclick: (e: Event) => { e.preventDefault(); void this.run(); } }, this.busy ? 'Writing…' : this.rec ? 'Fill again' : 'Fill this field'),
        h('button', { class: 'btn', type: 'button', disabled: this.busy, 'aria-expanded': String(this.open), title: 'Tell the AI what to use for this field', onclick: (e: Event) => { e.preventDefault(); this.open = !this.open; this.render(); } }, this.open ? 'Hide hint' : 'Add hint'),
        this.rec && !this.busy && h('button', { class: 'btn', type: 'button', onclick: (e: Event) => { e.preventDefault(); this.undo(); } }, 'Undo'),
        this.rec && this.ans?.source === 'ai' && !this.saved && !this.busy && h('button', { class: 'btn', type: 'button', onclick: (e: Event) => { e.preventDefault(); void this.keep(); } }, 'Save to my answers')),
      this.open && h('div', { class: 'row', style: 'margin-top:6px' }, input, h('button', { class: 'btn pri', type: 'button', disabled: this.busy, onclick: (e: Event) => { e.preventDefault(); void this.run(); } }, 'Fill')),
      this.msg && h('div', { class: `st ${this.msg.kind === 'info' ? '' : this.msg.kind}`, role: this.msg.kind === 'err' ? 'alert' : 'status' }, this.msg.text)));
    if (focusInput && this.open) (this.root.querySelector('input') as HTMLInputElement | null)?.focus({ preventScroll: true });
  }

  private undo() { if (this.rec) undoFill(this.rec); this.rec = null; this.ans = null; this.msg = { kind: 'info', text: 'Restored.' }; this.render(); }

  private async keep() {
    const text = this.field.el.value.trim(); // the user may have edited the draft: keep what is in the field now
    if (!text) return;
    const r = await this.env.send({ kind: 'saveAnswer', question: this.field.label.slice(0, 500), answer: text });
    if (r.ok) { this.saved = true; this.msg = { kind: 'info', text: 'Saved to your answer bank.' }; } else this.msg = { kind: 'err', text: r.error.message };
    this.render();
  }

  async run() {
    if (this.busy) return;
    this.busy = true; this.msg = { kind: 'info', text: this.instruction.trim() ? 'Writing with your hint…' : 'Looking for your answer or writing one from your CV…' }; this.render();
    try {
      const q: FormQuestion = { id: 'q0', text: this.field.label.slice(0, 1500), maxLength: this.field.maxLength, instruction: this.instruction.trim().slice(0, 600) || null };
      const r = await this.env.send<FilledAnswer[]>({ kind: 'formAnswers', questions: [q] });
      if (!r.ok) throw new Error(r.error.message);
      const a = r.data[0];
      if (!a) { this.msg = { kind: 'warn', text: 'No answer: your CV and saved answers do not cover this without guessing. Add a hint (what to use) or write it yourself.' }; return; }
      const first = this.rec; // "Fill again" keeps the ORIGINAL text as the undo target, not the previous draft
      const rec = fillField(this.field.el, a.answer, true);
      if (!rec) { this.msg = { kind: 'err', text: 'Could not write into this field.' }; return; }
      this.rec = first ? { ...rec, prev: first.prev, prevOutline: first.prevOutline } : rec; this.ans = a; this.saved = false;
      this.msg = a.source === 'bank' ? { kind: 'info', text: 'Filled with your saved answer.' } : { kind: 'warn', text: a.needsReview ? 'AI draft: it relies on an inference, please verify before applying.' : 'AI draft from your CV: please review before applying.' };
    } catch (e) { this.msg = { kind: 'err', text: (e as Error).message }; }
    finally { this.busy = false; this.render(); }
  }
}

/**
 * On job-application forms (any frame) puts a "Fill this field" control next to every open-ended question (and the few judgment fields
 * such as work authorization / notice period / salary). Plain detail fields (name, e-mail …) are left to the user. Never submits anything.
 */
export class FormAssistant {
  private tools = new Map<Element, FieldTool>();
  private idle = 0;
  private allowed: boolean | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private mo: MutationObserver | null = null;

  constructor(private env: AssistEnv) {}

  start() {
    if (!this.env.doc.documentElement) return;
    // observe the root, not <body>: hydrating frameworks (Greenhouse) can replace body or the whole document and would drop both the observer target and our controls
    this.mo = new MutationObserver((muts) => { if (!muts.every((m) => [...this.tools.values()].some((t) => t.host === m.target || t.host.contains(m.target)))) this.schedule(); });
    this.mo.observe(this.env.doc.documentElement, { childList: true, subtree: true });
    this.env.doc.defaultView?.addEventListener('popstate', () => this.schedule());
    void this.scan();
  }
  stop() { this.mo?.disconnect(); if (this.timer) clearTimeout(this.timer); for (const t of this.tools.values()) t.host.remove(); this.tools.clear(); }

  // backoff keeps the script cheap in frames and pages that never contain a form
  private schedule() { if (this.timer) clearTimeout(this.timer); this.timer = setTimeout(() => { this.timer = null; void this.scan(); }, (this.env.debounceMs ?? 400) * 2 ** Math.min(this.idle, 4)); }

  async scan() {
    if (this.allowed === false) return;
    // keep controls alive across page re-renders: drop those whose field is gone, re-attach those the page removed
    for (const [el, t] of this.tools) {
      if (!el.isConnected) { if (!t.isBusy) { t.host.remove(); this.tools.delete(el); } continue; }
      if (!t.host.isConnected) el.insertAdjacentElement('afterend', t.host);
    }
    const f = detectApplicationForm(this.env.doc, this.env.getUrl().href);
    this.idle = f || this.tools.size ? 0 : this.idle + 1;
    if (!f) return;
    const wanted = f.fields.filter((x) => x.kind === 'question' || (x.key && JUDGMENT_KEYS.includes(x.key))).filter((x) => !this.tools.has(x.el));
    if (!wanted.length) return;
    if (this.allowed === null) { this.allowed = (await this.env.enabled?.()) ?? true; if (!this.allowed) return this.stop(); }
    for (const x of wanted) { if (this.tools.has(x.el)) continue; const t = new FieldTool(x, this.env); this.tools.set(x.el, t); x.el.insertAdjacentElement('afterend', t.host); }
  }
}
