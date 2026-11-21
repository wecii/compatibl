import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as store from '../../src/background/store';
import { answerQuestions, cleanAnswer, draftAnswers, fit, urlCandidates } from '../../src/background/forms';
import { DEFAULT_SETTINGS } from '../../src/shared/settings';

const mem: Record<string, unknown> = {};
(globalThis as any).chrome = { storage: { local: { get: async (k: string) => ({ [k]: mem[k] }), set: async (o: Record<string, unknown>) => Object.assign(mem, o) } } };
const native: any = { request: vi.fn() };
const Q = [{ id: 'q0', text: 'Why do you want to join us?', maxLength: 40, instruction: null }, { id: 'q1', text: 'Tell us about a hard system.', maxLength: null, instruction: null }, { id: 'q2', text: 'Forbidden thing', maxLength: null, instruction: null }];

beforeEach(async () => {
  for (const k of Object.keys(mem)) delete mem[k]; native.request.mockReset(); await store.clearAll();
  await store.saveSettings({ ...DEFAULT_SETTINGS, acknowledgedPrivacy: true });
  await store.saveDocs({ baseCv: 'Senior engineer. Built Go services.' });
  await store.saveForm({ applicant: {}, answers: [{ id: 'b1', question: 'Why join us', answer: 'I admire {{company}} and want the {{role}} role because of its scale and mission.' }] });
});

describe('answerQuestions', () => {
  it('bank answers are inserted verbatim (placeholders only), AI drafts are fitted to maxLength, skipped questions are dropped', async () => {
    native.request.mockResolvedValue({ result: { answers: [
      { id: 'q0', bankId: 'b1', answer: 'IGNORED REWRITE', needsReview: false, skip: false },
      { id: 'q1', bankId: null, answer: 'I built a high-throughput ingestion platform.', needsReview: true, skip: false },
      { id: 'q2', bankId: null, answer: '', needsReview: false, skip: true },
    ] } });
    const out = await answerQuestions(native, Q, { url: 'https://boards.example/zattoo', title: 'Backend Engineer at Zattoo' });
    expect(out.map((o) => [o.id, o.source])).toEqual([['q0', 'bank'], ['q1', 'ai']]);
    expect(out[0].answer).not.toContain('IGNORED'); expect(out[0].answer.length).toBeLessThanOrEqual(40); expect(out[0].answer.startsWith('I admire')).toBe(true);
    expect(out[1]).toMatchObject({ needsReview: true, bankId: null });
    const req = native.request.mock.calls[0][0];
    expect(req).toMatchObject({ type: 'answerQuestions', job: null, hint: { title: 'Backend Engineer at Zattoo' }, bank: [{ id: 'b1' }] });
  });
  it('unknown bankId from the model is ignored (nothing invented)', async () => {
    native.request.mockResolvedValue({ result: { answers: [{ id: 'q0', bankId: 'nope', answer: '', needsReview: false, skip: false }] } });
    expect(await answerQuestions(native, [Q[0]], {})).toEqual([]);
  });
  it('requires privacy acknowledgement and something to answer from', async () => {
    await store.saveSettings({ acknowledgedPrivacy: false });
    await expect(answerQuestions(native, Q, {})).rejects.toThrow(/privacy/i);
    await store.saveSettings({ acknowledgedPrivacy: true }); await store.saveDocs({ baseCv: '' }); await store.saveForm({ applicant: {}, answers: [] });
    await expect(answerQuestions(native, Q, {})).rejects.toThrow(/base CV/);
    expect(native.request).not.toHaveBeenCalled();
  });
  it('draftAnswers turns AI drafts into bank-ready entries (placeholder note stripped)', async () => {
    native.request.mockImplementation(async (r: any) => ({ result: { answers: r.questions.slice(0, 2).map((q: any) => ({ id: q.id, bankId: null, answer: `Draft ${q.id}`, needsReview: true, skip: false })) } }));
    const d = await draftAnswers(native);
    expect(d).toHaveLength(2); expect(d[0]).toMatchObject({ source: 'ai', answer: 'Draft q0' }); expect(d[0].question).not.toContain('literal placeholders'); expect(d[0].question).toContain('{{company}}');
  });
  it('store.addAnswer never overwrites a hand-written answer; a repeated AI draft replaces the previous AI draft', async () => {
    await store.addAnswer('Why join us?', 'new', 'ai'); await store.addAnswer('why  join us', 'newer', 'ai');
    const why = (await store.getForm()).answers.filter((a) => /why/i.test(a.question));
    expect(why).toHaveLength(2);
    expect(why.find((a) => a.id === 'b1')!.answer).toContain('I admire'); // the user's own entry is intact
    expect(why.find((a) => a.source === 'ai')!.answer).toBe('newer');
  });
  it('instruction and applicant details travel to the host; meta-talk in AI answers is stripped and flagged for review', async () => {
    await store.saveForm({ applicant: { noticePeriod: '1 month' }, answers: [] });
    native.request.mockResolvedValue({ result: { answers: [{ id: 'q1', bankId: null, answer: 'Sure, here is the answer:\nBased on the provided CV, I built ingestion systems. I led a team of five.', needsReview: false, skip: false }] } });
    const out = await answerQuestions(native, [{ ...Q[1], instruction: 'use my Metavest experience' }], {});
    expect(native.request.mock.calls[0][0]).toMatchObject({ applicant: { noticePeriod: '1 month' }, questions: [{ instruction: 'use my Metavest experience' }] });
    expect(out[0].answer).toBe('I led a team of five.'); expect(out[0].needsReview).toBe(true);
  });
  it('an answer that is only meta-talk becomes "no answer"', async () => {
    native.request.mockResolvedValue({ result: { answers: [{ id: 'q1', bankId: null, answer: 'I filled this field because you asked me to use the CV.', needsReview: false, skip: false }] } });
    expect(await answerQuestions(native, [Q[1]], {})).toEqual([]);
  });
  it('cleanAnswer: leaves good answers alone; removes preambles, notes, quotes, placeholders, Turkish meta', () => {
    const ok = 'At Prime Solutions I built a high-throughput ingestion platform. It handled 500K daily interactions on AWS.';
    expect(cleanAnswer(ok)).toEqual({ text: ok, cleaned: false });
    expect(cleanAnswer('"' + ok + '"').text).toBe(ok);
    expect(cleanAnswer('Here is the answer:\n' + ok + '\nNote: verify the numbers.')).toEqual({ text: ok, cleaned: true });
    expect(cleanAnswer('Dear [Company], ' + ok).text).not.toContain('[Company]');
    expect(cleanAnswer('Benden CV doldurmamı istediğin için doldurdum. ' + ok).text).toBe(ok);
    expect(cleanAnswer('My CV lists this level, and I am fluent. ' + ok).text).toBe(ok);
    expect(cleanAnswer('Experience with "provided" libraries from the CV team. ' + ok).cleaned).toBe(false);
  });
  it('helpers: urlCandidates strips /apply, fit cuts at a word boundary', () => {
    expect(urlCandidates('https://x.io/jobs/12/apply?x=1')).toEqual(['https://x.io/jobs/12/apply?x=1', 'https://x.io/jobs/12']);
    expect(fit('aaaa bbbb cccc dddd', 12)).toBe('aaaa bbbb'); expect(fit('short', 50)).toBe('short'); expect(fit('whatever', null)).toBe('whatever');
  });
});
