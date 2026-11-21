// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { pickAdapter } from '../../src/content/adapters';

it('detects cards without relying on LinkedIn class names or data attributes', () => {
  document.body.innerHTML = readFileSync(`${__dirname}/../fixtures/linkedin/modern.html`, 'utf8');
  const url = new URL('https://www.linkedin.com/jobs/search-results/?currentJobId=4100000001');
  const cards = pickAdapter(url).extractCards(document, url);
  expect(cards.map((c) => c.key)).toEqual(['linkedin:4100000001', 'linkedin:4100000002']);
  expect(cards[0].input).toMatchObject({ title: 'Staff Engineer', company: 'Globex', location: 'Istanbul, Türkiye (Hybrid)', workModel: 'hybrid' });
  expect(cards[1].input).toMatchObject({ title: 'Backend Developer', company: 'Initech', workModel: 'remote' });
  expect(cards[0].element.contains(cards[1].element)).toBe(false);
});

it('detail title: ignores feedback-widget h2 and other jobs in the left list', () => {
  const url = new URL('https://www.linkedin.com/jobs/search-results/?currentJobId=4100000002');
  document.body.innerHTML = `<main>
    <h2>Are these search results helpful?</h2>
    <ul><li><a href="/jobs/view/4100000001/"><span>Staff Engineer</span></a></li><li><a href="/jobs/view/4100000002/"><span>Backend Developer</span></a></li></ul>
    <section><h2>Bu arama sonuçları faydalı mıydı?</h2><a href="/jobs/view/4100000002/">Backend Developer</a><div id="job-details">${'We build payment APIs in TypeScript and Go. '.repeat(5)}</div></section></main>`;
  const d = pickAdapter(url).extractDetail(document, url)!;
  expect(d.key).toBe('linkedin:4100000002');
  expect(d.input.title).toBe('Backend Developer');
  document.body.innerHTML = `<main><h2>Bu arama sonuçları faydalı mıydı?</h2><div id="job-details">${'Some long description text for the job. '.repeat(5)}</div></main>`;
  expect(pickAdapter(url).extractDetail(document, url)).toBeNull(); // no trustworthy title → no (wrong) detail
});

it('detects cards whose links only carry ?currentJobId= (new search-results layout)', () => {
  const url = new URL('https://www.linkedin.com/jobs/search-results/?currentJobId=5100000003&keywords=eng');
  document.body.innerHTML = `<main><div><div role="list">
    ${[1, 2, 3, 4, 5].map((n) => `<div class="c${n}"><div><a href="/jobs/search-results/?currentJobId=510000000${n}&keywords=eng"><span>Job Title ${n}</span></a><div><span>Company ${n}</span></div><div><span>Berlin</span></div></div></div>`).join('')}
  </div></div></main>`;
  const a = pickAdapter(url);
  const cards = a.extractCards(document, url);
  expect(cards.map((c) => c.key)).toEqual([1, 2, 3, 4, 5].map((n) => `linkedin:510000000${n}`));
  expect(cards[2].input).toMatchObject({ title: 'Job Title 3', company: 'Company 3' });
  expect(a.listKeys!(document)).toHaveLength(5);
});

describe('componentkey="job-card-component-ref-…" cards (current LinkedIn search-results layout)', () => {
  const url = new URL('https://www.linkedin.com/jobs/search-results/?currentJobId=4488007729');
  const card = (ck: string, inner: string) => `<div componentkey="${ck}"><div><div>${inner}</div></div></div>`;
  it('uses the card marker and finds the id via inner link, componentkey digits or an embedded urn', () => {
    document.body.innerHTML = `<main><div componentkey="SearchResultsMainContent">
      ${card('job-card-component-ref-a1b2c3', '<a href="/jobs/search-results/?currentJobId=4488007729&eBP=x"><span>Software Engineer</span></a><span>Globex</span><span>Berlin (Hybrid)</span>')}
      ${card('job-card-component-ref-4488007730', '<span>Backend Developer</span><span>Initech</span><span>Istanbul</span>')}
      ${card('job-card-component-ref-zzz', '<span data-x="urn:li:fsd_jobPosting:4488007731">Data Engineer</span><span>Hooli</span><span>Remote</span>')}
      ${card('job-card-component-ref-nothing', '<span>Mystery card without any id</span>')}
      <h2>Bu arama sonuçları faydalı mıydı?</h2>
    </div></main>`;
    const a = pickAdapter(url);
    const cards = a.extractCards(document, url);
    expect(cards.map((c) => c.key)).toEqual(['linkedin:4488007729', 'linkedin:4488007730', 'linkedin:4488007731']);
    expect(cards[0].input).toMatchObject({ title: 'Software Engineer', company: 'Globex', location: 'Berlin (Hybrid)', workModel: 'hybrid' });
    expect(cards[1].input).toMatchObject({ title: 'Backend Developer', company: 'Initech' });
    expect(cards[2].element.getAttribute('componentkey')).toBe('job-card-component-ref-zzz');
    expect(a.listKeys!(document).sort()).toEqual(cards.map((c) => c.key).sort());
  });
});
