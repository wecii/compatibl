// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { pickAdapter, htmlToText } from '../../src/content/adapters';
import { JobExtractionInputSchema } from '../../src/shared/schemas';

const load = (p: string, html?: string) => { document.open(); document.write(html ?? readFileSync(join(__dirname, '../fixtures', p), 'utf8')); document.close(); };
const U = (s: string) => new URL(s);

describe('pickAdapter', () => {
  it('routes by host, generic last', () => {
    expect(pickAdapter(U('https://www.linkedin.com/jobs/search/')).id).toBe('linkedin');
    expect(pickAdapter(U('https://boards.greenhouse.io/hooli')).id).toBe('greenhouse');
    expect(pickAdapter(U('https://job-boards.greenhouse.io/hooli/jobs/1')).id).toBe('greenhouse');
    expect(pickAdapter(U('https://jobs.lever.co/initech')).id).toBe('lever');
    expect(pickAdapter(U('https://example.com/careers/x')).id).toBe('generic');
    expect(pickAdapter(U('https://www.linkedin.com/feed/')).id).toBe('generic');
  });
});

describe('linkedin', () => {
  const url = U('https://www.linkedin.com/jobs/search/?currentJobId=3801234567');
  const a = pickAdapter(url);
  it('extracts cards with stable keys and valid inputs', () => {
    load('linkedin/listing.html');
    const cards = a.extractCards(document, url);
    expect(cards).toHaveLength(3);
    expect(cards[0].key).toBe('linkedin:3801234567');
    expect(cards[1].key).toBe('linkedin:3809876543');
    expect(cards[0].input).toMatchObject({ title: 'Senior Software Engineer', company: 'Acme Corp', workModel: 'hybrid', description: '' });
    expect(cards[1].input.workModel).toBe('remote');
    expect(cards[2].input.workModel).toBeNull();
    cards.forEach((c) => JobExtractionInputSchema.parse(c.input));
    expect(a.extractCards(document, url).map((c) => c.key)).toEqual(cards.map((c) => c.key));
  });
  it('extracts split-view detail', () => {
    load('linkedin/listing.html');
    const d = a.extractDetail(document, url)!;
    expect(d.key).toBe('linkedin:3801234567');
    expect(d.input.title).toBe('Senior Software Engineer');
    expect(d.input.location).toBe('Berlin, Germany');
    expect(d.input.description).toContain('TypeScript and Go');
    expect(d.input.workModel).toBe('hybrid');
  });
  it('extracts /jobs/view detail with salary + apply url', () => {
    const u = U('https://www.linkedin.com/jobs/view/3801234567/');
    load('linkedin/detail.html');
    const d = a.extractDetail(document, u)!;
    expect(d.key).toBe('linkedin:3801234567');
    expect(d.input.employmentType?.toLowerCase()).toBe('full-time');
    expect(d.input.seniority?.toLowerCase()).toBe('mid-senior level');
    expect(d.input.salaryText).toContain('120');
    expect(d.input.applyUrl).toBe('https://acme.example/apply/42');
    expect(d.input.description).toMatch(/- 5\+ years backend engineering/);
  });
  it('picks up dynamically added cards on re-run without changing existing keys', () => {
    load('linkedin/listing.html');
    const before = a.extractCards(document, url);
    const li = document.createElement('li');
    li.setAttribute('data-occludable-job-id', '3811111111');
    li.innerHTML = '<div class="job-card-container"><a class="job-card-list__title" href="/jobs/view/3811111111/">New Job</a></div>';
    document.querySelector('ul')!.appendChild(li);
    const after = a.extractCards(document, url);
    expect(after).toHaveLength(4);
    expect(after.slice(0, 3).map((c) => c.key)).toEqual(before.map((c) => c.key));
  });
  it('returns nothing on an unrelated page', () => {
    load('', '<html><body><p>hi</p></body></html>');
    expect(a.extractCards(document, url)).toEqual([]);
    expect(a.extractDetail(document, url)).toBeNull();
  });
});

describe('greenhouse', () => {
  const a = pickAdapter(U('https://boards.greenhouse.io/hooli'));
  it('listing', () => {
    const url = U('https://boards.greenhouse.io/hooli');
    load('greenhouse/listing.html');
    const cards = a.extractCards(document, url);
    expect(cards.map((c) => c.key)).toEqual(['greenhouse:hooli-4012345', 'greenhouse:hooli-4012346', 'greenhouse:hooli-4012347']);
    expect(cards[0].input).toMatchObject({ title: 'Backend Engineer', company: 'Hooli', location: 'San Francisco, CA' });
    expect(cards[1].input.workModel).toBe('remote');
    expect(cards[2].input.url).toBe('https://boards.greenhouse.io/hooli/jobs/4012347');
  });
  it('detail prefers JSON-LD and falls back to DOM', () => {
    const url = U('https://boards.greenhouse.io/hooli/jobs/4012345');
    load('greenhouse/detail.html');
    const d = a.extractDetail(document, url)!;
    expect(d.key).toBe('greenhouse:hooli-4012345');
    expect(d.input.company).toBe('Hooli');
    expect(d.input.location).toBe('San Francisco, CA, US');
    expect(d.input.employmentType).toBe('full time');
    expect(d.input.description).toContain('- Build APIs in Java');
    expect(d.input.jobKey).toBe('4012345');
    // DOM fallback
    document.querySelectorAll('script[type="application/ld+json"]').forEach((s) => s.remove());
    const d2 = a.extractDetail(document, url)!;
    expect(d2.input.title).toBe('Backend Engineer');
    expect(d2.input.description).toContain('Build APIs in Java');
  });
});

describe('lever', () => {
  const a = pickAdapter(U('https://jobs.lever.co/initech'));
  it('listing', () => {
    const url = U('https://jobs.lever.co/initech');
    load('lever/listing.html');
    const cards = a.extractCards(document, url);
    expect(cards).toHaveLength(2);
    expect(cards[0].key).toBe('lever:a1b2c3d4-0000-4000-8000-000000000001');
    expect(cards[0].input).toMatchObject({ title: 'Frontend Engineer', company: 'Initech', workModel: 'remote', employmentType: 'Full-time' });
    expect(cards[1].input.workModel).toBeNull();
  });
  it('detail', () => {
    const url = U('https://jobs.lever.co/initech/a1b2c3d4-0000-4000-8000-000000000001');
    load('lever/detail.html');
    const d = a.extractDetail(document, url)!;
    expect(d.input.title).toBe('Frontend Engineer');
    expect(d.input.company).toBe('Initech');
    expect(d.input.description).toContain('React dashboard');
    expect(d.input.description).toContain('Fluent English');
    expect(d.input.applyUrl).toContain('/apply');
    expect(JobExtractionInputSchema.safeParse(d.input).success).toBe(true);
  });
  it('detail null when not a posting page', () => {
    load('', '<html><body></body></html>');
    expect(a.extractDetail(document, U('https://jobs.lever.co/initech/x'))).toBeNull();
  });
});

describe('htmlToText', () => {
  it('keeps list and paragraph breaks; tolerates garbage', () => {
    expect(htmlToText('<p>A</p><ul><li>x</li><li>y</li></ul>')).toBe('A\n\n- x\n- y');
    expect(htmlToText(null)).toBe('');
    expect(htmlToText('&lt;p&gt;enc&lt;/p&gt;')).toBe('enc');
  });
});
