import type { BgPush, BgRequest, BgResponse, ConvoStep, JobStatus, StateInfo, TailorDoc, TailorOutcome } from '../shared/messages';
import type { JobExtractionInput } from '../shared/schemas';
import { hasEnoughContent } from '../shared/normalize';
import { pickAdapter, type DetailJob, type JobCard, type SiteAdapter } from './adapters';
import { badgeInfo } from './ui/render';
import { Badge, ListPanel, Panel, type BulkView, type ListEntry } from './ui/widgets';

const EMPTY_INPUT: JobExtractionInput = { platform: '', url: '', jobKey: null, title: null, company: null, location: null, workModel: null, employmentType: null, seniority: null, salaryText: null, applyUrl: null, description: '', compensation: null };
export type Send = <T = unknown>(req: BgRequest) => Promise<BgResponse<T>>;
export interface ControllerEnv {
  doc: Document; getUrl(): URL; send: Send; openSettings(): void; debounceMs?: number;
  /** same-origin page fetch used by "Analyze all" on non-LinkedIn sites (returns HTML or null) */
  fetchPage(url: string): Promise<string | null>;
  bulkDelayMs?: number; bulkWaitMs?: number;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Orchestrates detection → cache lookup → badge/panel rendering for one page.
 * Idempotent: scan() can be called any number of times; unchanged DOM is not reprocessed.
 */
export class Controller {
  private statuses = new Map<string, JobStatus>();
  private badges = new Map<string, Badge>();               // key -> badge
  private badgeEl = new WeakMap<HTMLElement, string>();    // card element -> key (processed marker)
  private cards = new Map<string, { card: JobCard; seen: boolean }>();
  private panel: Panel | null = null;
  private titleBadge: Badge | null = null;
  private list: ListPanel | null = null;
  private pageKeys = new Set<string>();
  private bulk = { running: false, stop: false, collected: 0, total: 0, message: null as string | null };
  private detailKey: string | null = null;
  private lastUrl = '';
  /** consecutive scans that found nothing; the rescan delay backs off so the script stays cheap on non-job pages (it now runs on every site). */
  private idleScans = 0;
  private state: StateInfo | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private mo: MutationObserver | null = null;
  private io: IntersectionObserver | null = null;
  private inputs = new Map<string, JobExtractionInput>();
  private queuedForAuto = new Set<string>();

  constructor(private env: ControllerEnv) {}

  async start() {
    const r = await this.env.send<StateInfo>({ kind: 'getState' });
    if (r.ok) this.state = r.data;
    if (this.state && !this.state.settings.enabled) return;
    this.mo = new MutationObserver(() => this.schedule());
    this.mo.observe(this.env.doc.body, { childList: true, subtree: true });
    if (typeof IntersectionObserver !== 'undefined') this.io = new IntersectionObserver((es) => this.onVisible(es), { threshold: 0.3 });
    const w = this.env.doc.defaultView;
    w?.addEventListener('popstate', () => this.schedule());
    w?.addEventListener('hashchange', () => this.schedule());
    (w as unknown as { navigation?: EventTarget })?.navigation?.addEventListener('navigatesuccess', () => this.schedule());
    await this.scan();
  }

  stop() { this.mo?.disconnect(); this.io?.disconnect(); this.clearAll(); if (this.timer) clearTimeout(this.timer); }

  /** Debounced rescan for MutationObserver / navigation bursts. */
  schedule() { if (this.timer) clearTimeout(this.timer); this.timer = setTimeout(() => { this.timer = null; void this.scan(); }, (this.env.debounceMs ?? 250) * 2 ** Math.min(this.idleScans, 4)); }

  onPush(p: BgPush) {
    if (p.kind === 'status') this.setStatus(p.key, p.status);
    else if (p.kind === 'convo') { if (p.key === this.detailKey) this.panel?.setConvo(p.steps); }
    else if (p.kind === 'applied') { const s = this.statuses.get(p.key); if (s?.state === 'done') this.setStatus(p.key, { ...s, applied: p.applied }); }
    else {
      if (this.state) this.state = { ...this.state, settings: p.settings, profileVersion: p.profileVersion };
      this.applyFilter();
      void this.relookupAll(); // profile/weights may have changed → re-resolve from cache (no AI call)
    }
  }

  private clearAll() {
    for (const b of this.badges.values()) b.destroy();
    this.badges.clear(); this.cards.clear(); this.panel?.destroy(); this.panel = null; this.titleBadge?.destroy(); this.titleBadge = null; this.list?.destroy(); this.list = null; this.pageKeys.clear(); this.detailKey = null; this.inputs.clear();
  }

  async scan() {
    const url = this.env.getUrl();
    if (url.href !== this.lastUrl) { // SPA navigation → drop everything tied to the previous page
      this.lastUrl = url.href; this.idleScans = 0;
      this.panel?.destroy(); this.panel = null; this.titleBadge?.destroy(); this.titleBadge = null; this.detailKey = null;
      this.env.doc.querySelectorAll('[data-jm-badge],[data-jm-title-badge],[data-jm-panel],[data-jm-list]').forEach((n) => n.remove()); // also strips orphans from a previous run
      for (const b of this.badges.values()) b.destroy();
      this.badges.clear(); this.cards.clear(); this.queuedForAuto.clear(); this.list?.destroy(); this.list = null; this.pageKeys.clear();
    }
    const adapter = pickAdapter(url);
    let cards: JobCard[] = []; let detail: DetailJob | null = null;
    try { cards = adapter.extractCards(this.env.doc, url); detail = adapter.extractDetail(this.env.doc, url); } catch { /* adapters must not throw; be defensive */ }

    this.idleScans = cards.length || detail ? 0 : this.idleScans + 1;

    // listing cards
    const live = new Set<string>(); const fresh: JobCard[] = [];
    for (const c of cards) {
      live.add(c.key);
      if ((this.inputs.get(c.key)?.description.length ?? 0) <= c.input.description.length) this.inputs.set(c.key, c.input); // never clobber a richer detail input
      const existing = this.badges.get(c.key);
      if (existing && existing.host.isConnected && c.element.contains(existing.host)) { this.cards.set(c.key, { card: c, seen: this.cards.get(c.key)?.seen ?? false }); continue; }
      if (existing) existing.destroy();
      c.element.querySelectorAll('[data-jm-badge]').forEach((n) => n.remove()); // never duplicate
      const b = new Badge(c.key, this.actionsFor(c.key), { compact: true });
      c.element.prepend(b.host); // left side of the card
      this.badges.set(c.key, b); this.badgeEl.set(c.element, c.key); this.cards.set(c.key, { card: c, seen: false });
      b.set(this.statuses.get(c.key) ?? { state: 'not-analyzed' });
      this.io?.observe(c.element);
      fresh.push(c);
    }
    for (const [k, b] of this.badges) if (!live.has(k) || !b.host.isConnected) { b.destroy(); this.badges.delete(k); this.cards.delete(k); }
    // Resolve cached status for EVERY job id in the page markup right away (also not-yet-rendered virtualized cards),
    // so a badge shows the correct state the moment its card appears.
    const known = new Set(fresh.map((c) => c.key));
    const pre = (adapter.listKeys?.(this.env.doc) ?? []).filter((k) => !known.has(k) && !this.statuses.has(k) && !this.inputs.has(k)).slice(0, 200);
    for (const k of pre) this.inputs.set(k, { ...EMPTY_INPUT, platform: adapter.id, url: url.href, jobKey: k.split(':')[1] ?? null });
    const batch = [...fresh.map((c) => ({ key: c.key, input: c.input })), ...pre.map((k) => ({ key: k, input: this.inputs.get(k)! }))];
    this.pageKeys = new Set([...live, ...(adapter.listKeys?.(this.env.doc) ?? [])]);
    if (batch.length) await this.lookup(batch);
    this.refreshList();

    // detail panel
    if (!detail) { this.titleBadge?.destroy(); this.titleBadge = null; if (this.panel && !this.env.doc.contains(this.panel.host)) { this.panel = null; this.detailKey = null; } return; }
    this.placeTitleBadge(detail);
    const descChanged = this.inputs.get(detail.key)?.description !== detail.input.description;
    this.inputs.set(detail.key, detail.input);
    if (this.detailKey !== detail.key || !this.panel || !this.env.doc.contains(this.panel.host)) {
      this.panel?.destroy(); this.env.doc.querySelectorAll('[data-jm-panel]').forEach((n) => n.remove());
      this.panel = new Panel(detail.key, this.actionsFor(detail.key));
      this.env.doc.body.append(this.panel.host);
      this.detailKey = detail.key;
      this.panel.set(this.statuses.get(detail.key) ?? { state: 'not-analyzed' });
      void this.env.send<ConvoStep[]>({ kind: 'getConvo', key: detail.key }).then((r) => { if (r.ok && this.panel && this.detailKey === detail!.key) this.panel.setConvo(r.data); });
      await this.lookup([{ key: detail.key, input: detail.input }]);
      await this.maybeAuto(detail.key);
    } else if (descChanged) { await this.lookup([{ key: detail.key, input: detail.input }]); await this.maybeAuto(detail.key); }
  }

  /** Score chip right next to the job title on detail pages (re-attached if the site re-renders the title). */
  private placeTitleBadge(detail: DetailJob) {
    const a = detail.anchor;
    if (!a) return;
    if (this.titleBadge && this.titleBadge.key === detail.key && a.nextElementSibling === this.titleBadge.host) return;
    this.titleBadge?.destroy();
    this.titleBadge = new Badge(detail.key, this.actionsFor(detail.key), { attr: 'data-jm-title-badge' });
    this.titleBadge.host.style.marginLeft = '10px'; this.titleBadge.host.style.verticalAlign = 'middle';
    a.after(this.titleBadge.host);
    this.titleBadge.set(this.statuses.get(detail.key) ?? { state: 'not-analyzed' });
  }

  private async lookup(jobs: { key: string; input: JobExtractionInput }[]) {
    if (!jobs.length) return;
    const r = await this.env.send<Record<string, JobStatus>>({ kind: 'lookup', jobs });
    if (!r.ok) { for (const j of jobs) this.setStatus(j.key, { state: 'failed', code: 'HOST_UNAVAILABLE', message: r.error.message }); return; }
    for (const [k, s] of Object.entries(r.data)) {
      const cur = this.statuses.get(k);
      if (cur && (cur.state === 'analyzing' || cur.state === 'queued') && s.state === 'not-analyzed') continue;
      this.setStatus(k, s);
    }
  }
  private async relookupAll() {
    const jobs = [...this.inputs].map(([key, input]) => ({ key, input })).filter((j) => this.badges.has(j.key) || j.key === this.detailKey);
    this.statuses.forEach((s, k) => { if (s.state === 'done') this.statuses.delete(k); });
    await this.lookup(jobs);
    if (this.detailKey) await this.maybeAuto(this.detailKey);
  }

  private setStatus(key: string, status: JobStatus) {
    this.statuses.set(key, status);
    this.badges.get(key)?.set(status);
    if (key === this.detailKey) { this.panel?.set(status); this.titleBadge?.set(status); }
    this.applyFilter();
    this.refreshList();
  }

  /** Left panel: analyzed jobs of the current listing page, best first. Only shown on listing pages (≥1 job id on the page). */
  private refreshList() {
    if (this.pageKeys.size < 1) { this.list?.destroy(); this.list = null; return; }
    if (!this.list || !this.env.doc.contains(this.list.host)) {
      this.list?.destroy();
      this.list = new ListPanel((key) => this.openFromList(key), { start: () => void this.analyzeAll(), stop: () => { this.bulk.stop = true; } });
      this.env.doc.body.append(this.list.host);
    }
    const entries: ListEntry[] = [];
    for (const key of this.pageKeys) {
      const s = this.statuses.get(key);
      if (s?.state !== 'done') continue;
      const info = badgeInfo(s);
      entries.push({ key, title: s.job.metadata.title, company: s.job.metadata.company, score: s.result.overallScore, cls: `s-${s.result.label === 'insufficient' ? 'weak' : s.result.label}`, label: `${info.text.replace(/^\d+% — /, '')}${s.applied ? ' · Applied ✓' : ''}`, rendered: this.cards.has(key) });
    }
    entries.sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
    const stats = { queued: 0, analyzing: 0, failed: 0 };
    for (const k of this.pageKeys) { const st = this.statuses.get(k)?.state; if (st === 'queued') stats.queued++; else if (st === 'analyzing') stats.analyzing++; else if (st === 'failed') stats.failed++; }
    const pending = this.pendingKeys();
    const view: BulkView = { pending: pending.length, unrendered: [...this.pageKeys].filter((k) => !this.cards.has(k) && this.statuses.get(k)?.state !== 'done').length,
      running: this.bulk.running, collected: this.bulk.collected, total: this.bulk.total, stats, message: this.bulk.message };
    this.list.set(entries, this.pageKeys.size, view);
  }

  /** Rendered cards of this page that still need an analysis (not done / queued / running). */
  private pendingKeys(): string[] {
    return [...this.cards.keys()].filter((k) => { const s = this.statuses.get(k)?.state; return s !== 'done' && s !== 'queued' && s !== 'analyzing'; });
  }

  /**
   * "Analyze all": gather the full text of every not-yet-analyzed job of this page, then queue the analyses (the service worker runs
   * them in parallel up to the concurrency setting). User-initiated, bounded, stoppable; only jobs listed on THIS page.
   *  - LinkedIn: click each card like a user would and read the detail pane (no extra requests; the original selection is restored).
   *  - Other sites: same-origin fetch of each job page with the user's own session, parsed by the site adapter.
   */
  async analyzeAll() {
    if (this.bulk.running) return;
    const st = await this.env.send<StateInfo>({ kind: 'getState' });
    if (st.ok) this.state = st.data;
    if (!this.state?.hasProfile) { this.bulk.message = 'Create your profile in the extension settings first.'; this.refreshList(); return; }
    if (!this.state.settings.acknowledgedPrivacy) { this.bulk.message = 'Acknowledge the privacy notice in the extension settings first.'; this.refreshList(); return; }
    const keys = this.pendingKeys().slice(0, 60);
    const url0 = this.env.getUrl(); const adapter = pickAdapter(url0);
    const startKey = this.detailKey;
    Object.assign(this.bulk, { running: true, stop: false, collected: 0, total: keys.length, message: null }); this.refreshList();
    let skipped = 0; let shown = startKey;
    try {
      for (const key of keys) {
        if (this.bulk.stop || this.env.getUrl().pathname !== url0.pathname) break;
        const card = this.cards.get(key)?.card; if (!card) { skipped++; continue; }
        if (adapter.id === 'linkedin') shown = key;
        const input = adapter.id === 'linkedin' ? await this.collectByClick(key, card, adapter) : await this.collectByFetch(card);
        this.bulk.collected++;
        if (input && hasEnoughContent(input)) { this.inputs.set(key, input); this.env.send({ kind: 'analyze', key, input, priority: 5 }); } else skipped++;
        this.refreshList();
        await sleep(this.env.bulkDelayMs ?? 400); // be gentle with the site
      }
    } finally {
      this.bulk.running = false;
      if (skipped) this.bulk.message = `${skipped} job(s) could not be read (text not available) and were skipped.`;
      if (adapter.id === 'linkedin' && startKey && startKey !== shown) this.restoreSelection(startKey);
      this.refreshList();
    }
  }
  private async collectByClick(key: string, card: JobCard, adapter: SiteAdapter): Promise<JobExtractionInput | null> {
    const link = card.element.querySelector<HTMLElement>('a[href*="/jobs/view/"], a[href*="currentJobId="]') ?? card.element.querySelector<HTMLElement>('a[href]') ?? card.element;
    link.click();
    const deadline = Date.now() + (this.env.bulkWaitMs ?? 10_000);
    while (Date.now() < deadline && !this.bulk.stop) {
      const d = adapter.extractDetail(this.env.doc, this.env.getUrl());
      if (d && d.key === key && hasEnoughContent(d.input)) return { ...d.input, title: d.input.title ?? card.input.title, company: d.input.company ?? card.input.company };
      await sleep(250);
    }
    return null;
  }
  private async collectByFetch(card: JobCard): Promise<JobExtractionInput | null> {
    try {
      const u = new URL(card.input.url, this.env.getUrl());
      if (u.origin !== this.env.getUrl().origin) return null; // same-origin only
      const res = await this.env.fetchPage(u.href); if (!res) return null;
      const doc = new DOMParser().parseFromString(res, 'text/html');
      const d = pickAdapter(u).extractDetail(doc, u);
      return d ? { ...d.input, title: d.input.title ?? card.input.title, company: d.input.company ?? card.input.company } : null;
    } catch { return null; }
  }
  private restoreSelection(key: string) {
    const card = this.cards.get(key)?.card;
    (card?.element.querySelector<HTMLElement>('a[href*="/jobs/view/"], a[href*="currentJobId="]') ?? card?.element.querySelector<HTMLElement>('a[href]'))?.click();
  }
  private openFromList(key: string) {
    const card = this.cards.get(key)?.card;
    if (!card) return;
    card.element.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
    const prev = card.element.style.outline; card.element.style.outline = '2px solid #4f46e5';
    setTimeout(() => { card.element.style.outline = prev; }, 1600);
    (card.element.querySelector<HTMLElement>('a[href*="/jobs/view/"]') ?? card.element.querySelector<HTMLElement>('a[href]'))?.click(); // let the site open the job exactly as a normal click would
  }

  private actionsFor(key: string) {
    return {
      analyze: (force: boolean) => this.analyze(key, 10, force),
      cancel: () => void this.env.send({ kind: 'cancel', key }),
      openSettings: () => this.env.openSettings(),
      setApplied: (applied: boolean) => void this.env.send({ kind: 'setApplied', key, applied }),
      openJobs: () => void this.env.send({ kind: 'openJobs' }),
      setFlag: (flag: 'language' | 'notCompatible', value: boolean | null) => void this.env.send({ kind: 'setFlag', key, flag, value }),
      tailor: (doc: TailorDoc) => {
        const panel = this.panel; if (!panel || panel.key !== key) return;
        panel.setDoc(doc, { state: 'running' });
        void this.env.send<TailorOutcome>({ kind: 'tailor', key, doc }).then(
          (r) => panel.setDoc(doc, r.ok ? { state: 'done', outcome: r.data } : { state: 'error', message: r.error.message }),
          (e) => panel.setDoc(doc, { state: 'error', message: (e as Error).message }));
      },
    };
  }
  private analyze(key: string, priority: number, force = false) {
    const input = this.inputs.get(key);
    if (!input) return;
    if (!hasEnoughContent(input)) { this.setStatus(key, { state: 'preliminary', reason: 'Only listing metadata is available. Open the job to analyze it.' }); return; }
    void this.env.send({ kind: 'analyze', key, input, priority, force });
  }
  private async maybeAuto(key: string) {
    const st = this.statuses.get(key);
    if (this.state?.settings.autoAnalyze !== 'visible' || this.queuedForAuto.has(key)) return;
    if (st && st.state !== 'not-analyzed') return;
    const input = this.inputs.get(key);
    if (!input || !hasEnoughContent(input)) return;
    this.queuedForAuto.add(key); this.analyze(key, 20);
  }
  private onVisible(entries: IntersectionObserverEntry[]) {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      const key = this.badgeEl.get(e.target as HTMLElement);
      if (!key) continue;
      const rec = this.cards.get(key); if (rec) rec.seen = true;
      void this.maybeAuto(key); // only analyzes when the card already carries enough content
    }
  }
  /** minScore filter: dim (never hide / reorder) cards below threshold. */
  private applyFilter() {
    const min = this.state?.settings.minScore ?? 0;
    for (const [key, { card }] of this.cards) {
      const s = this.statuses.get(key);
      const below = min > 0 && s?.state === 'done' && (s.result.overallScore ?? 0) < min;
      card.element.style.opacity = below ? '0.35' : '';
    }
  }
}
