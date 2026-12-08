import { STAGE_ICON, STAGE_LABEL } from '../../shared/stages';
import type { ConvoStep, JobStatus, TailorDoc } from '../../shared/messages';
import { h } from './dom';
import { badgeInfo, convoView, statusBody, type Actions, type DocStates, type MsgState, type PrepState } from './render';
import { CSS } from './styles';

function shadowHost(attrs: Record<string, string>): { host: HTMLElement; root: HTMLElement } {
  const host = h('span', attrs);
  host.style.cssText = 'display:inline-block;max-width:100%';
  const sr = host.attachShadow({ mode: 'open' });
  const root = h('div', { class: 'root' });
  sr.append(h('style', {}, CSS), root);
  return { host, root };
}

/** Compact badge + click-to-open popover. Lives in its own shadow root (style isolation). */
export class Badge {
  host: HTMLElement; private root: HTMLElement; private pop: HTMLElement | null = null; private status: JobStatus = { state: 'not-analyzed' };
  private onDoc = (e: Event) => { if (this.pop && !e.composedPath().includes(this.host)) this.close(); };
  private onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') this.close(); };
  constructor(public key: string, private actions: Actions, private opts: { attr?: string; compact?: boolean; profileName?: string } = {}) {
    const s = shadowHost({ [opts.attr ?? 'data-jm-badge']: key });
    this.host = s.host; this.root = s.root; this.render();
  }
  set(status: JobStatus) { this.status = status; this.render(); }
  private render() {
    const i = badgeInfo(this.status);
    const wrap = h('span', { class: 'wrap' });
    const btn = h('button', {
      class: `badge ${i.cls}`, title: this.status.state === 'done' ? `${i.text} · ${i.title}` : i.title, 'aria-haspopup': 'dialog', 'aria-expanded': String(!!this.pop),
      onclick: (e) => { e.preventDefault(); e.stopPropagation(); this.pop ? this.close() : this.open(); },
    }, h('span', { class: 'dot' }), this.opts.compact && this.status.state === 'done' && this.status.result.overallScore != null ? `${this.status.result.overallScore}%${this.status.stage ? ` ${STAGE_ICON[this.status.stage]}` : this.status.applied ? ' ✓' : ''}` : i.text + (this.status.state === 'done' && this.status.stage ? ` ${STAGE_ICON[this.status.stage]} ${STAGE_LABEL[this.status.stage]}` : this.status.state === 'done' && this.status.applied ? ' ✓ Applied' : ''));
    wrap.append(btn);
    if (this.pop) { this.pop = this.buildPop(); wrap.append(this.pop); }
    this.root.replaceChildren(wrap);
  }
  private buildPop() {
    return h('div', { class: 'pop', role: 'dialog', 'aria-label': 'Job compatibility details', onclick: (e) => e.stopPropagation() }, statusBody(this.status, this.actions, false, undefined, undefined, undefined, this.opts.profileName));
  }
  private open() { this.pop = this.buildPop(); this.render(); document.addEventListener('click', this.onDoc, true); document.addEventListener('keydown', this.onKey); }
  close() { if (!this.pop) return; this.pop = null; this.render(); document.removeEventListener('click', this.onDoc, true); document.removeEventListener('keydown', this.onKey); }
  destroy() { this.close(); this.host.remove(); }
}

/** Collapsible side panel for detail pages. Singleton per page. */
export class Panel {
  host: HTMLElement; private root: HTMLElement; private open = true; private status: JobStatus = { state: 'not-analyzed' };
  private steps: ConvoStep[] = []; private showConvo = false; private expanded = new Set<string>();
  private docs: DocStates = { cv: { state: 'idle' }, coverLetter: { state: 'idle' } };
  private msg: MsgState = { state: 'idle' }; private msgNote = '';
  private prep: PrepState = { state: 'idle' };
  constructor(public key: string, private actions: Actions, private profileName?: string) {
    const s = shadowHost({ 'data-jm-panel': key }); this.host = s.host; this.root = s.root;
    this.host.style.cssText = 'all:initial'; this.render();
  }
  set(status: JobStatus) {
    this.status = status;
    if (status.state === 'done' && status.recruiterMessage && this.msg.state === 'idle') this.msg = { state: 'done', text: status.recruiterMessage }; // restore the saved draft after a reload
    if (status.state === 'done' && status.interviewPrep && this.prep.state === 'idle') this.prep = { state: 'done', prep: status.interviewPrep }; // restore the saved preparation after a reload
    this.render();
  }
  /** Called by the controller around a tailor request. */
  setDoc(doc: TailorDoc, st: DocStates[TailorDoc]) { this.docs = { ...this.docs, [doc]: st }; this.render(); }
  setPrep(st: PrepState) { this.prep = st; this.render(); }
  setMsg(st: MsgState) { this.msg = st; this.render(); }
  setConvo(steps: ConvoStep[]) { this.steps = steps; this.render(); }
  private render() {
    const prevScroll = this.root.querySelector('.body')?.scrollTop ?? 0;
    const panel = h('aside', { class: `panel ${this.open ? '' : 'closed'}`, 'aria-label': 'Job compatibility' },
      h('button', { class: 'tab', 'aria-expanded': String(this.open), onclick: () => { this.open = !this.open; this.render(); } }, this.open ? 'Hide match' : 'Job match'),
      h('div', { class: 'body' }, h('h3', {}, 'Job compatibility'), ...(this.profileName ? [h('div', { class: 'profile-label' }, `Profile: ${this.profileName}`)] : []),
        h('button', { class: 'btn', 'aria-pressed': String(this.showConvo), style: 'margin:6px 0', onclick: () => { this.showConvo = !this.showConvo; this.render(); } },
          this.showConvo ? 'Hide conversation' : `Show conversation${this.steps.length ? ` (${this.steps.length})` : ''}`),
        this.showConvo ? convoView(this.steps, this.expanded, () => this.render()) : statusBody(this.status, this.actions, true, this.docs, { st: this.msg, note: this.msgNote, onNote: (v) => { this.msgNote = v; } }, this.prep, this.profileName)));
    this.root.replaceChildren(panel);
    const body = this.root.querySelector('.body'); if (body) body.scrollTop = prevScroll;
  }
  destroy() { this.host.remove(); }
}

export interface ListEntry { key: string; title: string; company: string | null; score: number | null; cls: string; label: string; rendered: boolean }
export interface BulkView {
  pending: number; /** analyzed, not-applied jobs on this page that can be re-run */ reanalyzable: number; unrendered: number; running: boolean; collected: number; total: number;
  stats: { queued: number; analyzing: number; failed: number }; message: string | null;
}
export interface BulkActions { start(force?: boolean): void; stop(): void }

/** Left-side collapsible list of already-analyzed jobs on the current listing page (best first) + "Analyze all". */
export class ListPanel {
  host: HTMLElement; private root: HTMLElement; private open = false; private entries: ListEntry[] = []; private total = 0;
  private bulk: BulkView = { pending: 0, reanalyzable: 0, unrendered: 0, running: false, collected: 0, total: 0, stats: { queued: 0, analyzing: 0, failed: 0 }, message: null };
  private confirming: 'new' | 're' | null = null; private confirmTimer: ReturnType<typeof setTimeout> | null = null;
  constructor(private onPick: (key: string) => void, private bulkActions: BulkActions) {
    const s = shadowHost({ 'data-jm-list': '1' }); this.host = s.host; this.root = s.root; this.host.style.cssText = 'all:initial'; this.render();
  }
  set(entries: ListEntry[], total: number, bulk: BulkView) {
    const same = total === this.total && JSON.stringify(entries) === JSON.stringify(this.entries) && JSON.stringify(bulk) === JSON.stringify(this.bulk);
    this.entries = entries; this.total = total; this.bulk = bulk; if (!same) this.render();
  }
  private clickAll(mode: 'new' | 're') {
    if (this.confirming !== mode) {
      if (this.confirmTimer) clearTimeout(this.confirmTimer);
      this.confirming = mode; this.render();
      this.confirmTimer = setTimeout(() => { this.confirming = null; this.render(); }, 6000);
      return;
    }
    if (this.confirmTimer) clearTimeout(this.confirmTimer);
    this.confirming = null; this.bulkActions.start(mode === 're');
  }
  private bulkBox() {
    const b = this.bulk; const st = b.stats; const busy = st.queued + st.analyzing;
    const box = h('div', { style: 'margin:8px 0 4px' });
    if (b.running) {
      box.append(h('div', { class: 'row', style: 'margin:0' }, h('button', { class: 'btn', onclick: () => this.bulkActions.stop() }, 'Stop'),
        h('span', { class: 'mut', role: 'status' }, `Collecting job texts… ${b.collected}/${b.total}`)),
        h('div', { class: 'track', style: 'margin-top:6px' }, h('div', { class: 'fill', style: `width:${b.total ? Math.round((b.collected / b.total) * 100) : 0}%` })));
    } else {
      const label = this.confirming === 'new' ? `Click again to confirm (${b.pending} AI analyses)` : `Analyze all (${b.pending})`;
      box.append(h('button', { class: `btn ${this.confirming === 'new' ? 'pri' : ''}`, disabled: b.pending === 0, onclick: () => this.clickAll('new') }, b.pending === 0 ? 'Nothing left to analyze' : label));
      if (b.reanalyzable > 0) {
        const re = this.confirming === 're' ? `Click again to confirm (${b.reanalyzable} AI analyses, applied jobs are skipped)` : `Reanalyze all jobs (${b.reanalyzable})`;
        box.append(h('button', { class: `btn ${this.confirming === 're' ? 'pri' : ''}`, style: 'margin-top:6px', title: 'Re-run the analysis of every analyzed job on this page that you have not applied to.', onclick: () => this.clickAll('re') }, re));
      }
    }
    if (busy || st.failed) box.append(h('div', { class: 'mut', role: 'status', style: 'margin-top:6px' }, `queued ${st.queued} · analyzing ${st.analyzing}${st.failed ? ` · failed ${st.failed}` : ''}`));
    if (b.unrendered > 0 && !b.running) box.append(h('div', { class: 'mut', style: 'margin-top:4px' }, `${b.unrendered} more job(s) are not loaded yet — scroll the list to include them.`));
    if (b.message) box.append(h('div', { class: 'alert', role: 'alert' }, b.message));
    return box;
  }
  private render() {
    const prevScroll = this.root.querySelector('.body')?.scrollTop ?? 0;
    const list = this.entries.length
      ? this.entries.map((e) => h('button', { class: `item ${e.cls}`, disabled: !e.rendered, title: e.rendered ? `${e.label} — click to open` : 'Scroll the list to load this job', onclick: () => this.onPick(e.key) },
          h('span', { class: 'sc' }, e.score == null ? '—' : `${e.score}%`),
          h('span', {}, h('div', { class: 't' }, e.title), h('div', { class: 'mut' }, `${e.company ?? ''}${e.company ? ' · ' : ''}${e.label}`))))
      : [h('p', { class: 'mut' }, 'No analyzed jobs on this page yet. Open a job and press Analyze, or use Analyze all.')];
    this.root.replaceChildren(h('aside', { class: `lpanel ${this.open ? '' : 'closed'}`, 'aria-label': 'Analyzed jobs on this page' },
      h('button', { class: 'tab', 'aria-expanded': String(this.open), onclick: () => { this.open = !this.open; this.render(); } }, this.open ? 'Hide list' : `Analyzed (${this.entries.length})${this.bulk.running || this.bulk.stats.analyzing ? ' …' : ''}`),
      h('div', { class: 'body' }, h('h3', {}, 'Analyzed on this page'), h('div', { class: 'mut' }, `${this.entries.length} of ${this.total} jobs · best match first`), this.bulkBox(), list)));
    const b = this.root.querySelector('.body'); if (b) b.scrollTop = prevScroll;
  }
  destroy() { if (this.confirmTimer) clearTimeout(this.confirmTimer); this.host.remove(); }
}
