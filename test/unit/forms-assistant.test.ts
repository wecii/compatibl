// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FormAssistant } from '../../src/content/forms/assistant';
import type { BgRequest, BgResponse } from '../../src/shared/messages';

const load = (p: string) => { document.open(); document.write(readFileSync(join(__dirname, '../fixtures/forms', p), 'utf8')); document.close(); };
const wait = (ms = 40) => new Promise((r) => setTimeout(r, ms));
const tools = () => [...document.querySelectorAll('[data-jm-field]')] as HTMLElement[];
const toolFor = (id: string) => (document.getElementById(id)!.nextElementSibling as HTMLElement | null);
const click = (host: HTMLElement | null, text: string) => ([...host!.shadowRoot!.querySelectorAll('button')].find((b) => b.textContent === text) as HTMLButtonElement).click();
const text = (host: HTMLElement | null) => host!.shadowRoot!.querySelector('.t')!.textContent!;
const val = (id: string) => (document.getElementById(id) as HTMLInputElement).value;
const live: FormAssistant[] = [];

function setup(over: Partial<Record<BgRequest['kind'], (r: any) => BgResponse>> = {}, enabled = true) {
  const calls: BgRequest[] = [];
  const send = vi.fn(async (req: BgRequest): Promise<BgResponse> => {
    calls.push(req);
    if (over[req.kind]) return over[req.kind]!(req);
    if (req.kind === 'formAnswers') return { ok: true, data: [{ id: 'q0', answer: 'I built an ingestion service handling 500K daily interactions.', source: 'ai', bankId: null, needsReview: false }] };
    return { ok: true, data: true };
  });
  const a = new FormAssistant({ doc: document, getUrl: () => new URL('https://job-boards.greenhouse.io/embed/job_app?for=z&token=1'), send: send as never, openSettings: () => {}, debounceMs: 5, enabled: async () => enabled });
  live.push(a);
  return { a, calls };
}
afterEach(() => { live.splice(0).forEach((x) => x.stop()); document.body.innerHTML = ''; });

describe('FormAssistant (per-field controls)', () => {
  it('adds a control only to open questions (and judgment fields), never to name/e-mail/phone/sensitive fields', async () => {
    load('greenhouse.html'); const { a, calls } = setup(); a.start(); await wait();
    expect(toolFor('q1')).not.toBeNull(); expect(toolFor('q2')).not.toBeNull();
    for (const id of ['first_name', 'last_name', 'email', 'phone', 'linkedin', 'g', 'd', 's']) expect(toolFor(id)?.hasAttribute('data-jm-field') ?? false).toBe(false);
    expect(tools()).toHaveLength(2); expect(calls).toEqual([]); // nothing is sent until the user clicks
  });
  it('judgment fields (notice period, work authorization, salary) get the control too', async () => {
    load('ashby.html'); const { a } = setup(); a.start(); await wait();
    expect(toolFor('x1')).not.toBeNull(); expect(toolFor('np')).not.toBeNull(); expect(toolFor('loc')?.hasAttribute('data-jm-field') ?? false).toBe(false);
  });
  it('click → asks for exactly this field, writes the full answer into it, nothing is submitted; Undo restores', async () => {
    load('greenhouse.html'); let submitted = false; document.querySelector('form')!.addEventListener('submit', () => { submitted = true; });
    const { a, calls } = setup(); a.start(); await wait();
    click(toolFor('q1'), 'Fill this field'); await wait(60);
    expect(val('q1')).toBe('I built an ingestion service handling 500K daily interactions.'); expect(val('q2')).toBe('');
    const ask = calls.find((c) => c.kind === 'formAnswers') as Extract<BgRequest, { kind: 'formAnswers' }>;
    expect(ask.questions).toEqual([{ id: 'q0', text: 'Why are you interested in working at Zattoo?', maxLength: 600, instruction: null }]);
    expect(text(toolFor('q1'))).toContain('AI draft'); expect(submitted).toBe(false);
    click(toolFor('q1'), 'Undo'); expect(val('q1')).toBe('');
  });
  it('the hint box sends the user\'s instruction with the question (Enter submits), and the instruction never lands in the field itself', async () => {
    load('greenhouse.html'); const { a, calls } = setup(); a.start(); await wait();
    click(toolFor('q2'), 'Add hint');
    const input = toolFor('q2')!.shadowRoot!.querySelector('input') as HTMLInputElement;
    input.value = 'use my Metavest experience from the CV'; input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await wait(60);
    const ask = calls.filter((c) => c.kind === 'formAnswers').at(-1) as Extract<BgRequest, { kind: 'formAnswers' }>;
    expect(ask.questions[0]).toMatchObject({ instruction: 'use my Metavest experience from the CV' });
    expect(val('q2')).not.toContain('Metavest');
  });
  it('replaces text already in the field on an explicit click, and Undo brings back the ORIGINAL text even after "Fill again"', async () => {
    load('greenhouse.html'); document.getElementById('q1')!.textContent = ''; (document.getElementById('q1') as HTMLTextAreaElement).value = 'my notes';
    const { a } = setup(); a.start(); await wait();
    // the field already has text → the form detector skips it, so no control; clear it, fill twice, then undo
    (document.getElementById('q1') as HTMLTextAreaElement).value = ''; await a.scan();
    click(toolFor('q1'), 'Fill this field'); await wait(60); (document.getElementById('q1') as HTMLTextAreaElement).value += ' edited'; click(toolFor('q1'), 'Fill again'); await wait(60);
    expect(val('q1')).toBe('I built an ingestion service handling 500K daily interactions.');
    click(toolFor('q1'), 'Undo'); expect(val('q1')).toBe('');
  });
  it('"Save to my answers" keeps what is in the field now (user edits included)', async () => {
    load('greenhouse.html'); const { a, calls } = setup(); a.start(); await wait();
    click(toolFor('q2'), 'Fill this field'); await wait(60);
    (document.getElementById('q2') as HTMLTextAreaElement).value = 'My edited answer'; click(toolFor('q2'), 'Save to my answers'); await wait();
    expect(calls.find((c) => c.kind === 'saveAnswer')).toMatchObject({ answer: 'My edited answer', question: expect.stringContaining('complex backend system') });
  });
  it('no answer / AI error are explained next to the field and leave it untouched', async () => {
    load('greenhouse.html'); let mode = 'none';
    const { a } = setup({ formAnswers: () => (mode === 'none' ? { ok: true, data: [] } : { ok: false, error: { code: 'CLI_ERROR', message: 'claude exploded' } }) }); a.start(); await wait();
    click(toolFor('q1'), 'Fill this field'); await wait(60); expect(text(toolFor('q1'))).toContain('No answer'); expect(val('q1')).toBe('');
    mode = 'err'; click(toolFor('q1'), 'Fill this field'); await wait(60); expect(text(toolFor('q1'))).toContain('claude exploded'); expect(val('q1')).toBe('');
  });
  it('controls survive the page re-rendering the document (React hydration recovery drops foreign nodes)', async () => {
    load('greenhouse.html'); const { a } = setup(); a.start(); await wait();
    toolFor('q1')!.remove(); document.body.append(document.createElement('div')); await wait(60);
    expect(toolFor('q1')?.hasAttribute('data-jm-field')).toBe(true);
    click(toolFor('q1'), 'Fill this field'); await wait(60); expect(val('q1')).toContain('ingestion');
  });
  it('nothing on non-application pages or when the extension is disabled', async () => {
    load('newsletter.html'); const n = setup(); n.a.start(); await wait(); expect(tools()).toHaveLength(0); n.a.stop();
    load('greenhouse.html'); const d = setup({}, false); d.a.start(); await wait(); expect(tools()).toHaveLength(0);
  });
});
