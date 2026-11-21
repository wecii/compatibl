// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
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
