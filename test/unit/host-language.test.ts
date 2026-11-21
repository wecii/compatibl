import { describe, expect, it } from 'vitest';
import { analyzeMatchPrompt, normalizeJobPrompt, parseResumePrompt } from '../../src/host/prompts';
import { jobInput, normalizedJob, profile } from './host-util';

describe('English-only output rule', () => {
  it('is present in every task prompt (TR/DE sources are translated)', () => {
    for (const p of [normalizeJobPrompt(jobInput('Aufgaben:\n- Entwicklung von APIs\nAnforderungs:\n- 5 Jahre Erfahrung')), analyzeMatchPrompt(normalizedJob() as any, profile() as any), parseResumePrompt('Özgeçmiş: Kıdemli yazılım mühendisi, 8 yıl deneyim')]) {
      expect(p).toContain('ALWAYS write every free-text value you produce in ENGLISH');
      expect(p).toContain('English, Turkish or German');
    }
  });
});
