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
    }, h('span', { class: 'dot' }), this.opts.compact && this.status.state === 'done' && this.status.result.overallScore != null ? `${this.status.result.overallScore}%` : i.text);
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
