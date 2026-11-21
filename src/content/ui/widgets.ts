import type { ConvoStep, JobStatus } from '../../shared/messages';
import { h } from './dom';
import { badgeInfo, convoView, statusBody, type Actions } from './render';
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
  constructor(public key: string, private actions: Actions, private opts: { attr?: string; compact?: boolean } = {}) {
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
    }, h('span', { class: 'dot' }), this.opts.compact && this.status.state === 'done' && this.status.result.overallScore != null ? `${this.status.result.overallScore}%${this.status.applied ? ' ✓' : ''}` : i.text + (this.status.state === 'done' && this.status.applied ? ' ✓ Applied' : ''));
    wrap.append(btn);
    if (this.pop) { this.pop = this.buildPop(); wrap.append(this.pop); }
    this.root.replaceChildren(wrap);
  }
  private buildPop() {
    return h('div', { class: 'pop', role: 'dialog', 'aria-label': 'Job compatibility details', onclick: (e) => e.stopPropagation() }, statusBody(this.status, this.actions, false));
  }
  private open() { this.pop = this.buildPop(); this.render(); document.addEventListener('click', this.onDoc, true); document.addEventListener('keydown', this.onKey); }
  close() { if (!this.pop) return; this.pop = null; this.render(); document.removeEventListener('click', this.onDoc, true); document.removeEventListener('keydown', this.onKey); }
  destroy() { this.close(); this.host.remove(); }
}

/** Collapsible side panel for detail pages. Singleton per page. */
export class Panel {
  host: HTMLElement; private root: HTMLElement; private open = true; private status: JobStatus = { state: 'not-analyzed' };
  private steps: ConvoStep[] = []; private showConvo = false; private expanded = new Set<string>();
  constructor(public key: string, private actions: Actions) {
    const s = shadowHost({ 'data-jm-panel': key }); this.host = s.host; this.root = s.root;
    this.host.style.cssText = 'all:initial'; this.render();
  }
  set(status: JobStatus) { this.status = status; this.render(); }
  setConvo(steps: ConvoStep[]) { this.steps = steps; this.render(); }
  private render() {
    const prevScroll = this.root.querySelector('.body')?.scrollTop ?? 0;
    const panel = h('aside', { class: `panel ${this.open ? '' : 'closed'}`, 'aria-label': 'Job compatibility' },
      h('button', { class: 'tab', 'aria-expanded': String(this.open), onclick: () => { this.open = !this.open; this.render(); } }, this.open ? 'Hide match' : 'Job match'),
      h('div', { class: 'body' }, h('h3', {}, 'Job compatibility'),
        h('button', { class: 'btn', 'aria-pressed': String(this.showConvo), style: 'margin:6px 0', onclick: () => { this.showConvo = !this.showConvo; this.render(); } },
          this.showConvo ? 'Hide conversation' : `Show conversation${this.steps.length ? ` (${this.steps.length})` : ''}`),
        this.showConvo ? convoView(this.steps, this.expanded, () => this.render()) : statusBody(this.status, this.actions, true)));
    this.root.replaceChildren(panel);
    const body = this.root.querySelector('.body'); if (body) body.scrollTop = prevScroll;
  }
  destroy() { this.host.remove(); }
}

export interface ListEntry { key: string; title: string; company: string | null; score: number | null; cls: string; label: string; rendered: boolean }

/** Left-side collapsible list of already-analyzed jobs on the current listing page (best first). */
export class ListPanel {
  host: HTMLElement; private root: HTMLElement; private open = false; private entries: ListEntry[] = []; private total = 0;
  constructor(private onPick: (key: string) => void) {
    const s = shadowHost({ 'data-jm-list': '1' }); this.host = s.host; this.root = s.root; this.host.style.cssText = 'all:initial'; this.render();
  }
  set(entries: ListEntry[], total: number) {
    const same = total === this.total && JSON.stringify(entries) === JSON.stringify(this.entries);
    this.entries = entries; this.total = total; if (!same) this.render();
  }
  private render() {
    const prevScroll = this.root.querySelector('.body')?.scrollTop ?? 0;
    const list = this.entries.length
      ? this.entries.map((e) => h('button', { class: `item ${e.cls}`, disabled: !e.rendered, title: e.rendered ? `${e.label} — click to open` : 'Scroll the list to load this job', onclick: () => this.onPick(e.key) },
          h('span', { class: 'sc' }, e.score == null ? '—' : `${e.score}%`),
          h('span', {}, h('div', { class: 't' }, e.title), h('div', { class: 'mut' }, `${e.company ?? ''}${e.company ? ' · ' : ''}${e.label}`))))
      : [h('p', { class: 'mut' }, 'No analyzed jobs on this page yet. Open a job and press Analyze.')];
    this.root.replaceChildren(h('aside', { class: `lpanel ${this.open ? '' : 'closed'}`, 'aria-label': 'Analyzed jobs on this page' },
      h('button', { class: 'tab', 'aria-expanded': String(this.open), onclick: () => { this.open = !this.open; this.render(); } }, this.open ? 'Hide list' : `Analyzed (${this.entries.length})`),
      h('div', { class: 'body' }, h('h3', {}, 'Analyzed on this page'), h('div', { class: 'mut' }, `${this.entries.length} of ${this.total} jobs · best match first`), list)));
    const b = this.root.querySelector('.body'); if (b) b.scrollTop = prevScroll;
  }
  destroy() { this.host.remove(); }
}
