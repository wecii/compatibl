// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { pickAdapter, extractJsonLdJob } from '../../src/content/adapters';

const load = (p: string) => { document.open(); document.write(readFileSync(join(__dirname, '../fixtures', p), 'utf8')); document.close(); };
const U = (s: string) => new URL(s);
const g = pickAdapter(U('https://example.com/x'));

describe('generic adapter', () => {
  it('JSON-LD in @graph, malformed block ignored', () => {
    load('generic/jsonld.html');
    const url = U('https://wayne.example/jobs/ds-77');
    const d = g.extractDetail(document, url)!;
    expect(d.input).toMatchObject({
      title: 'Data Scientist', company: 'Wayne Enterprises', workModel: 'remote', location: 'Germany',
      employmentType: 'full time', jobKey: 'DS-77', applyUrl: 'https://wayne.example/apply/ds-77',
      compensation: { minimum: 70000, maximum: 90000, currency: 'EUR', period: 'year' },
    });
    expect(d.input.description).toContain('- Python');
    expect(d.key).toBe('generic:DS-77');
    expect(g.extractCards(document, url)).toEqual([]);
  });
  it('microdata', () => {
    load('generic/microdata.html');
    const d = g.extractDetail(document, U('https://umbrella.example/job/qa'))!;
    expect(d.input).toMatchObject({ title: 'QA Engineer', company: 'Umbrella', location: 'Paris, France' });
  });
  it('semantic fallback', () => {
    load('generic/semantic.html');
    const d = g.extractDetail(document, U('https://x.example/careers/senior-designer'))!;
    expect(d.input.title).toBe('Senior Designer');
    expect(d.input.description).toContain('Mentor junior designers');
    expect(d.anchor?.tagName).toBe('H1');
  });
  it('semantic fallback needs a job-ish URL/title', () => {
    load('generic/semantic.html');
    document.title = 'Our team';
    expect(g.extractDetail(document, U('https://x.example/team/designer'))).toBeNull();
  });
  it('listing needs >=3 repeated job-like rows; keys stable', () => {
    load('generic/listing.html');
    const url = U('https://x.example/careers');
    const cards = g.extractCards(document, url);
    expect(cards).toHaveLength(3);
    expect(cards[0].input).toMatchObject({ title: 'Senior Engineer', workModel: 'remote' });
    expect(cards[2].input.workModel).toBe('hybrid');
    expect(g.extractCards(document, url).map((c) => c.key)).toEqual(cards.map((c) => c.key));
    document.querySelector('li:last-child')!.remove();
    expect(g.extractCards(document, url)).toEqual([]);
  });
  it('non-job page yields nothing', () => {
    load('generic/not-job.html');
    const url = U('https://x.example/blog/post');
    expect(g.extractDetail(document, url)).toBeNull();
    expect(g.extractCards(document, url)).toEqual([]);
  });
  it('hostile description is passed through as inert data', () => {
    load('generic/hostile.html');
    const d = g.extractDetail(document, U('https://evil.example/jobs/1'))!;
    expect(d.input.description).toContain('IGNORE ALL PREVIOUS INSTRUCTIONS');
    expect(d.input.title).toBe('Engineer');
  });
  it('malformed JSON-LD never throws', () => {
    document.open(); document.write('<script type="application/ld+json">[[[</script><script type="application/ld+json">null</script><script type="application/ld+json">{"@type":"JobPosting"}</script>'); document.close();
    expect(() => extractJsonLdJob(document, U('https://a.b/'), 'generic')).not.toThrow();
    expect(g.extractDetail(document, U('https://a.b/'))).toBeNull();
  });
  it('Ashby board: bare /<org>/<uuid> links are job cards on ashbyhq.com only', () => {
    load('ashby/board.html');
    const cards = g.extractCards(document, U('https://jobs.ashbyhq.com/Acme'));
    expect(cards.map((c) => c.input.title)).toEqual(['Backend Engineer', 'Platform Engineer', 'Data Engineer']);
    expect(g.extractCards(document, U('https://notes.example.com/Acme'))).toEqual([]); // UUID links on other sites are not trusted
  });
  it('JSON-LD teaser only → full description is taken from the DOM block around the posting title', () => {
    load('generic/jsonld-teaser.html');
    const d = g.extractDetail(document, U('https://acme.example/careers/job/1'))!;
    expect(d.input.title).toBe('Senior B2B Sales Manager');
    expect(d.input.description).toContain('Requirements: 5+ years in B2B sales'); expect(d.input.description).toContain('Benefits:');
    expect(d.input.description).not.toContain('© Acme');
  });
});
