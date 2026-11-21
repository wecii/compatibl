import type { JobStatus } from '../../shared/messages';
import { h } from './dom';
import { badgeInfo, statusBody, type Actions } from './render';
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
  constructor(public key: string, private actions: Actions) {
    const s = shadowHost({ 'data-jm-badge': key });
    this.host = s.host; this.root = s.root; this.render();
  }
  set(status: JobStatus) { this.status = status; this.render(); }
  private render() {
    const i = badgeInfo(this.status);
    const wrap = h('span', { class: 'wrap' });
    const btn = h('button', {
      class: `badge ${i.cls}`, title: i.title, 'aria-haspopup': 'dialog', 'aria-expanded': String(!!this.pop),
      onclick: (e) => { e.preventDefault(); e.stopPropagation(); this.pop ? this.close() : this.open(); },
    }, h('span', { class: 'dot' }), i.text);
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
  constructor(public key: string, private actions: Actions) {
    const s = shadowHost({ 'data-jm-panel': key }); this.host = s.host; this.root = s.root;
    this.host.style.cssText = 'all:initial'; this.render();
  }
  set(status: JobStatus) { this.status = status; this.render(); }
  private render() {
    const panel = h('aside', { class: `panel ${this.open ? '' : 'closed'}`, 'aria-label': 'Job compatibility' },
      h('button', { class: 'tab', 'aria-expanded': String(this.open), onclick: () => { this.open = !this.open; this.render(); } }, this.open ? 'Hide match' : 'Job match'),
      h('div', { class: 'body' }, h('h3', {}, 'Job compatibility'), statusBody(this.status, this.actions, true)));
    this.root.replaceChildren(panel);
  }
  destroy() { this.host.remove(); }
}
