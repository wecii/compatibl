// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Controller } from '../../src/content/controller';
import type { BgRequest, BgResponse, JobStatus } from '../../src/shared/messages';
import { DEFAULT_SETTINGS } from '../../src/shared/settings';

const fx = (p: string) => readFileSync(join(__dirname, '../fixtures', p), 'utf8');
const body = (html: string) => new DOMParser().parseFromString(html, 'text/html').body.innerHTML;

function setup(html: string, href: string, settings = {}, extra: { hasProfile?: boolean; fetchPage?: (u: string) => Promise<string | null> } = {}) {
  document.body.innerHTML = body(html);
  let url = new URL(href);
  const calls: BgRequest[] = [];
  const send = vi.fn(async (req: BgRequest): Promise<BgResponse> => {
    calls.push(req);
    if (req.kind === 'getState') return { ok: true, data: { settings: { ...DEFAULT_SETTINGS, acknowledgedPrivacy: true, ...settings }, hasProfile: extra.hasProfile ?? true, profileVersion: 'v1', host: { connected: true, error: null } } };
    if (req.kind === 'lookup') return { ok: true, data: Object.fromEntries(req.jobs.map((j) => [j.key, { state: 'not-analyzed' } satisfies JobStatus])) };
    return { ok: true, data: true };
  });
  const c = new Controller({ doc: document, getUrl: () => url, send: send as never, openSettings: () => {}, debounceMs: 5, bulkDelayMs: 1, bulkWaitMs: 300, fetchPage: extra.fetchPage ?? (async () => null) });
  return { c, calls, setUrl: (u: string) => { url = new URL(u); } };
}
const badges = () => document.querySelectorAll('[data-jm-badge]');
const badgeText = (el: Element) => el.shadowRoot!.querySelector('.badge')!.textContent;
const wait = (ms = 30) => new Promise((r) => setTimeout(r, ms));

afterEach(() => { document.body.innerHTML = ''; });

describe('Controller on a non-job page (the script now runs on every https site)', () => {
  it('stays inert: no lookups, no injected UI, no AI work, even while the DOM keeps changing', async () => {
    const { c, calls } = setup('<html><body><main><h1>Inbox</h1><a href="/mail/1">Hello</a><a href="/mail/2">Hi there</a></main></body></html>', 'https://mail.example.com/u/0/');
    await c.start();
    for (let i = 0; i < 4; i++) { document.body.append(document.createElement('div')); await wait(40); }
    expect(calls.map((x) => x.kind).filter((k) => k !== 'getState')).toEqual([]);
    expect(document.querySelectorAll('[data-jm-badge],[data-jm-panel],[data-jm-title-badge],[data-jm-list]').length).toBe(0);
    c.stop();
  });
});

describe('Controller on LinkedIn listing', () => {
  const href = 'https://www.linkedin.com/jobs/search/?currentJobId=3801234567';
  it('injects one badge per card, shows "Not Analyzed" (no fabricated score), and never duplicates', async () => {
    const { c, calls } = setup(fx('linkedin/listing.html'), href);
    await c.start();
    expect(badges().length).toBe(3);
    expect([...badges()].every((b) => badgeText(b)!.includes('Not Analyzed'))).toBe(true);
    for (let i = 0; i < 5; i++) await c.scan(); // unchanged DOM → nothing new
    expect(badges().length).toBe(3);
    expect(document.querySelectorAll('[data-jm-title-badge]').length).toBe(1);
    expect(calls.filter((x) => x.kind === 'lookup')).toHaveLength(2); // one for cards, one for the split-view detail
    c.stop();
  });
  it('MutationObserver: dynamically added cards get badges; mutations do not duplicate', async () => {
    const { c } = setup(fx('linkedin/listing.html'), href);
    await c.start();
    const list = document.querySelector('li[data-occludable-job-id]')!.parentElement!;
    const clone = document.querySelector('li[data-occludable-job-id]')!.cloneNode(true) as HTMLElement;
    clone.setAttribute('data-occludable-job-id', '999'); clone.querySelectorAll('[data-job-id]').forEach((e) => e.setAttribute('data-job-id', '999'));
    clone.querySelectorAll('a[href*="/jobs/view/"]').forEach((a) => a.setAttribute('href', '/jobs/view/999/'));
    clone.querySelectorAll('[data-jm-badge]').forEach((n) => n.remove());
    list.append(clone);
    await wait(60);
    expect(badges().length).toBe(4);
    document.body.append(document.createElement('div')); await wait(60); // unrelated mutation
    expect(badges().length).toBe(4);
    c.stop();
  });
  it('pushes update badges; done shows score + label; failed shows state', async () => {
    const { c } = setup(fx('linkedin/listing.html'), href);
    await c.start();
    c.onPush({ kind: 'status', key: 'linkedin:3801234567', status: { state: 'analyzing', stage: 'matching' } });
    expect(badgeText(badges()[0])).toContain('Matching');
    c.onPush({ kind: 'status', key: 'linkedin:3809876543', status: { state: 'failed', code: 'TIMEOUT', message: 'x' } });
    expect(badgeText(badges()[1])).toContain('Analysis Failed');
    c.stop();
  });
  it('SPA navigation clears old components and does not duplicate', async () => {
    const { c, setUrl } = setup(fx('linkedin/listing.html'), href);
    await c.start();
    expect(document.querySelectorAll('[data-jm-panel]').length).toBe(1);
    setUrl('https://www.linkedin.com/feed/');
    document.body.innerHTML = '<main><h1>Feed</h1></main>';
    await c.scan();
    expect(badges().length).toBe(0);
    expect(document.querySelectorAll('[data-jm-panel]').length).toBe(0);
    setUrl(href); document.body.innerHTML = body(fx('linkedin/listing.html'));
    await c.scan(); await c.scan();
    expect(badges().length).toBe(3);
    expect(document.querySelectorAll('[data-jm-panel]').length).toBe(1);
    c.stop();
  });
});

describe('Controller on detail pages', () => {
  it('creates one panel; analyze click sends request; auto mode analyzes once', async () => {
    const { c, calls } = setup(fx('greenhouse/detail.html'), 'https://boards.greenhouse.io/hooli/jobs/4001', { autoAnalyze: 'visible' });
    await c.start(); await c.scan();
    expect(document.querySelectorAll('[data-jm-panel]').length).toBe(1);
    expect(calls.filter((x) => x.kind === 'analyze')).toHaveLength(1);
    c.stop();
  });
  it('manual mode does not analyze on its own; panel button does', async () => {
    const { c, calls } = setup(fx('lever/detail.html'), 'https://jobs.lever.co/initech/0b6a3f0e-1111-4c5d-8e6f-123456789abc');
    await c.start();
    expect(calls.some((x) => x.kind === 'analyze')).toBe(false);
    const panel = document.querySelector('[data-jm-panel]')!;
    (panel.shadowRoot!.querySelector('.btn.pri') as HTMLButtonElement).click();
    expect(calls.filter((x) => x.kind === 'analyze')).toHaveLength(1);
    c.stop();
  });
  it('non-job pages inject nothing', async () => {
    const { c } = setup(fx('generic/not-job.html'), 'https://example.com/blog/post');
    await c.start();
    expect(badges().length + document.querySelectorAll('[data-jm-panel]').length).toBe(0);
    c.stop();
  });
  it('hostile description is rendered as text only', async () => {
    const { c } = setup(fx('generic/hostile.html'), 'https://example.com/careers/hostile');
    await c.start();
    c.onPush({ kind: 'status', key: [...document.querySelectorAll('[data-jm-panel]')][0]?.getAttribute('data-jm-panel') ?? 'none', status: { state: 'failed', code: 'INTERNAL', message: '<img src=x onerror=alert(1)>' } });
    expect(document.querySelector('img')).toBeNull();
    expect([...document.querySelectorAll('[data-jm-panel]')].every((p) => !p.shadowRoot!.querySelector('img'))).toBe(true);
    c.stop();
  });
});

describe('prefetch of virtualized listing ids', () => {
  it('looks up cached status for placeholder cards (id only, no content yet) in the same batch', async () => {
    const href = 'https://www.linkedin.com/jobs/search/?currentJobId=3801234567';
    const { c, calls } = setup(fx('linkedin/listing.html') .replace('</ul>', '<li data-occludable-job-id="777001"></li><li data-occludable-job-id="777002"></li></ul>'), href);
    await c.start();
    const keys = calls.filter((x) => x.kind === 'lookup').flatMap((x: any) => x.jobs.map((j: any) => j.key));
    expect(keys).toContain('linkedin:777001');
    expect(keys).toContain('linkedin:777002');
    expect(badges().length).toBe(3); // no badge for cards without content
    c.stop();
  });
});

describe('left list of analyzed jobs', () => {
  const done = (title: string, score: number, label = 'good') => ({ state: 'done', cached: true, flags: { language: { detected: [], override: null, active: false }, notCompatible: false }, job: { metadata: { title, company: 'Acme' }, location: {}, compensation: {}, requirements: { mustHave: [], niceToHave: [] }, responsibilities: [], confidence: 0.8 }, result: { overallScore: score, rawScore: score, capped: false, label, confidence: 0.8, categories: {}, weightsUsed: {}, strengths: [], concerns: [], matchedRequirements: [], missingRequirements: [], partialMatches: [], insufficientInfo: [], hardConstraintViolations: [], explanation: '', analyzedAt: new Date().toISOString() } }) as unknown as JobStatus;
  it('lists analyzed jobs of the page best-first, collapsed by default, and opens a card on click', async () => {
    const href = 'https://www.linkedin.com/jobs/search/?currentJobId=3801234567';
    const { c } = setup(fx('linkedin/listing.html'), href);
    await c.start();
    const list = () => document.querySelector('[data-jm-list]')!.shadowRoot!;
    expect(document.querySelectorAll('[data-jm-list]').length).toBe(1);
    expect(list().querySelector('.lpanel')!.classList.contains('closed')).toBe(true);
    expect(list().querySelectorAll('.item').length).toBe(0);
    c.onPush({ kind: 'status', key: 'linkedin:3801234567', status: done('Senior A', 61, 'partial') });
    c.onPush({ kind: 'status', key: 'linkedin:3809876543', status: done('Backend B', 88, 'strong') });
    const items = [...list().querySelectorAll('.item')];
    expect(items.map((i) => i.querySelector('.sc')!.textContent)).toEqual(['88%', '61%']);
    expect(items[0].querySelector('.t')!.textContent).toBe('Backend B');
    let clicked = 0; document.querySelector('a[href*="3809876543"]')!.addEventListener('click', (e) => { e.preventDefault(); clicked++; });
    (items[0] as HTMLButtonElement).click();
    expect(clicked).toBe(1);
    await c.scan(); await c.scan();
    expect(document.querySelectorAll('[data-jm-list]').length).toBe(1); // never duplicated
    c.stop();
  });
  it('is not shown on single-job detail pages', async () => {
    const { c } = setup(fx('greenhouse/detail.html'), 'https://boards.greenhouse.io/hooli/jobs/4001');
    await c.start();
    expect(document.querySelectorAll('[data-jm-list]').length).toBe(0); // greenhouse detail has no listing cards
    c.stop();
  });
});


describe('Analyze all', () => {
  const listBtn = () => [...document.querySelector('[data-jm-list]')!.shadowRoot!.querySelectorAll<HTMLButtonElement>('.body .btn')];
  const find = (re: RegExp) => listBtn().find((b) => re.test(b.textContent ?? ''));
  const analyzeKeys = (calls: BgRequest[]) => calls.filter((x) => x.kind === 'analyze').map((x: any) => x.key);

  it('LinkedIn: clicks each card, reads the detail pane, queues every job, then restores the original selection (needs a confirming 2nd click)', async () => {
    const href = 'https://www.linkedin.com/jobs/search/?currentJobId=3801234567';
    const { c, calls, setUrl } = setup(fx('linkedin/listing.html'), href);
    // simulate LinkedIn's SPA: clicking a card swaps the detail pane + URL
    const titles: Record<string, string> = { '3801234567': 'Senior Software Engineer', '3809876543': 'Staff Platform Engineer', '3805550000': 'Data Engineer' };
    const clicks: string[] = [];
    document.querySelectorAll<HTMLAnchorElement>('a[href*="/jobs/view/"]').forEach((a) => a.addEventListener('click', (e) => {
      e.preventDefault(); const id = /(\d{10})/.exec(a.getAttribute('href')!)![1]; clicks.push(id);
      setUrl(`https://www.linkedin.com/jobs/search/?currentJobId=${id}`);
      document.querySelector('.job-details-jobs-unified-top-card__job-title')!.textContent = titles[id];
      document.querySelector('#job-details')!.textContent = `${titles[id]}. ` + 'We build payment APIs with TypeScript, Go and Kubernetes. '.repeat(6);
    }));
    await c.start();
    expect(find(/Analyze all \(3\)/)).toBeTruthy();
    find(/Analyze all/)!.click();                       // 1st click only asks for confirmation
    expect(analyzeKeys(calls)).toHaveLength(0);
    expect(find(/Click again to confirm/)).toBeTruthy();
    find(/Click again/)!.click();
    for (let i = 0; i < 60 && analyzeKeys(calls).length < 3; i++) await wait(20);
    await wait(30);
    expect(analyzeKeys(calls).sort()).toEqual(['linkedin:3801234567', 'linkedin:3805550000', 'linkedin:3809876543']);
    const first = calls.find((x) => x.kind === 'analyze') as any;
    expect(first.input.description.length).toBeGreaterThan(200);
    expect(clicks.at(-1)).toBe('3801234567');            // original selection restored
    c.stop();
  });

  it('LinkedIn: URL changes before the pane re-renders -> stale previous job text is never attached to the new job', async () => {
    const href = 'https://www.linkedin.com/jobs/search/?currentJobId=3801234567';
    const { c, calls, setUrl } = setup(fx('linkedin/listing.html'), href);
    const titles: Record<string, string> = { '3801234567': 'Senior Software Engineer', '3809876543': 'Staff Platform Engineer', '3805550000': 'Data Engineer' };
    const body = (id: string) => `${titles[id]}. ` + `Unique ${id} role building payment APIs with TypeScript, Go and Kubernetes. `.repeat(6);
    document.querySelectorAll<HTMLAnchorElement>('a[href*="/jobs/view/"]').forEach((a) => a.addEventListener('click', (e) => {
      e.preventDefault(); const id = /(\d{10})/.exec(a.getAttribute('href')!)![1];
      setUrl(`https://www.linkedin.com/jobs/search/?currentJobId=${id}`);       // URL first…
      setTimeout(() => {                                                          // …title/description lag behind
        document.querySelector('.job-details-jobs-unified-top-card__job-title')!.textContent = titles[id];
        document.querySelector('#job-details')!.textContent = body(id);
      }, 60);
    }));
    await c.start();
    find(/Analyze all/)!.click(); find(/Click again/)!.click();
    for (let i = 0; i < 100 && analyzeKeys(calls).length < 3; i++) await wait(20);
    await wait(30);
    for (const x of calls.filter((x) => x.kind === 'analyze') as any[]) expect(x.input.description).toContain(`Unique ${x.key.split(':')[1]} `);
    c.stop();
  });

  it('Reanalyze all: re-collects every analyzed, not-applied job and sends force:true (needs its own confirmation)', async () => {
    const detail = fx('greenhouse/detail.html');
    const { c, calls } = setup(fx('greenhouse/listing.html'), 'https://boards.greenhouse.io/hooli', {}, { fetchPage: async () => detail });
    await c.start();
    find(/Analyze all/)!.click(); find(/Click again/)!.click();
    for (let i = 0; i < 60 && analyzeKeys(calls).length < 3; i++) await wait(20);
    expect(calls.filter((x: any) => x.kind === 'analyze' && x.force)).toHaveLength(0);
    // simulate the background finishing all three; the first one is already applied to
    const skipKey = (calls.find((x) => x.kind === 'analyze') as any).key;
    for (const x of calls.filter((x) => x.kind === 'analyze') as any[]) c.onPush({ kind: 'status', key: x.key, status: { state: 'done', cached: false, applied: x.key === skipKey, flags: { language: { detected: [], override: null, active: false }, notCompatible: false }, job: { metadata: { title: 't', company: 'c' } }, result: { overallScore: 70, label: 'good', hardConstraintViolations: [] } } as never });
    await wait(20);
    const before = calls.length;
    find(/Reanalyze all jobs \(2\)/)!.click();
    expect(calls.length).toBe(before);                 // first click only asks for confirmation
    find(/Click again/)!.click();
    for (let i = 0; i < 60 && calls.slice(before).filter((x) => x.kind === 'analyze').length < 2; i++) await wait(20);
    const re = calls.slice(before).filter((x) => x.kind === 'analyze') as any[];
    expect(re).toHaveLength(2); expect(re.every((x) => x.force === true && x.key !== skipKey)).toBe(true);
    c.stop();
  });

  it('other sites: same-origin fetch + adapter, no navigation', async () => {
    const detail = fx('greenhouse/detail.html');
    const fetched: string[] = [];
    const { c, calls } = setup(fx('greenhouse/listing.html'), 'https://boards.greenhouse.io/hooli', {}, { fetchPage: async (u) => { fetched.push(u); return detail; } });
    await c.start();
    const n = document.querySelectorAll('[data-jm-badge]').length;
    expect(n).toBe(3);
    find(/Analyze all/)!.click(); find(/Click again/)!.click();
    for (let i = 0; i < 60 && analyzeKeys(calls).length < n; i++) await wait(20);
    expect(analyzeKeys(calls)).toHaveLength(3);
    expect(fetched.every((u) => u.startsWith('https://boards.greenhouse.io/'))).toBe(true);
    c.stop();
  });

  it('refuses without a profile (no clicks, no AI requests)', async () => {
    const { c, calls } = setup(fx('greenhouse/listing.html'), 'https://boards.greenhouse.io/hooli', {}, { hasProfile: false, fetchPage: async () => { throw new Error('must not fetch'); } });
    await c.start();
    find(/Analyze all/)!.click(); find(/Click again/)!.click(); await wait(40);
    expect(analyzeKeys(calls)).toHaveLength(0);
    expect(document.querySelector('[data-jm-list]')!.shadowRoot!.textContent).toContain('Create your profile');
    c.stop();
  });

  it('Stop button halts collection', async () => {
    let fetches = 0;
    const { c, calls } = setup(fx('greenhouse/listing.html'), 'https://boards.greenhouse.io/hooli', {}, { fetchPage: async () => { fetches++; await wait(40); return fx('greenhouse/detail.html'); } });
    await c.start();
    find(/Analyze all/)!.click(); find(/Click again/)!.click();
    await wait(10); find(/Stop/)!.click();
    await wait(200);
    expect(fetches).toBeLessThan(3);
    expect(analyzeKeys(calls).length).toBeLessThan(3);
    c.stop();
  });
});
