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
