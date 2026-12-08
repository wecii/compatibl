// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { statusBody } from '../../src/content/ui/render';

const status = (detected: string[], override: boolean | null, notCompatible = false) => ({
  state: 'done', cached: true, applied: false,
  job: { metadata: { title: 'T', company: 'Acme' }, location: {}, compensation: {}, requirements: { mustHave: [], niceToHave: [] }, responsibilities: [], confidence: 0.8, id: 'j' },
  result: { overallScore: 39, rawScore: 88, capped: true, label: notCompatible ? 'incompatible' : 'blocked', confidence: 0.8, categories: {}, weightsUsed: {}, strengths: [], concerns: [], missingRequirements: [], matchedRequirements: [], partialMatches: [], insufficientInfo: [], hardConstraintViolations: ['x'], explanation: '', analyzedAt: new Date().toISOString() },
  flags: { language: { detected, override, active: override ?? detected.length > 0 }, notCompatible },
}) as never;
const actions = () => ({ analyze: vi.fn(), cancel: vi.fn(), openSettings: vi.fn(), setApplied: vi.fn(), setStage: vi.fn(), openJobs: vi.fn(), tailor: vi.fn(), recruiterMessage: vi.fn(), interviewPrep: vi.fn(), interviewGuide: vi.fn(), setFlag: vi.fn() });
const box = (el: HTMLElement, label: string) => el.querySelector(`input[aria-label^="${label}"]`) as HTMLInputElement;
const toggle = (i: HTMLInputElement, on: boolean) => { i.checked = on; i.dispatchEvent(new Event('change')); };

describe('panel flag checkboxes', () => {
  it('language: shows the detection; unticking a detected blocker stores "false", ticking back to the detected state resets to automatic', () => {
    const a = actions(); const el = statusBody(status(['German (B2)'], null), a, true);
    expect(el.textContent).toContain('Detected in the posting: German (B2)');
    const cb = box(el, 'Requires a language'); expect(cb.checked).toBe(true);
    toggle(cb, false); expect(a.setFlag).toHaveBeenLastCalledWith('language', false);
    const el2 = statusBody(status(['German (B2)'], false), a, true);
    expect(el2.textContent).toContain('Set by you'); toggle(box(el2, 'Requires a language'), true); expect(a.setFlag).toHaveBeenLastCalledWith('language', null);
  });
  it('language: nothing detected → ticking it manually stores "true"; "Back to automatic" clears it', () => {
    const a = actions(); const el = statusBody(status([], null), a, true);
    expect(el.textContent).toContain('Nothing detected'); toggle(box(el, 'Requires a language'), true); expect(a.setFlag).toHaveBeenLastCalledWith('language', true);
    const el2 = statusBody(status([], true), a, true); (el2.querySelector('a') as HTMLElement).click(); expect(a.setFlag).toHaveBeenLastCalledWith('language', null);
  });
  it('NotCompatibl toggles on and off; shown only in the full panel, never in the compact popover', () => {
    const a = actions(); const el = statusBody(status([], null), a, true);
    toggle(box(el, 'NotCompatibl'), true); expect(a.setFlag).toHaveBeenLastCalledWith('notCompatible', true);
    const on = statusBody(status([], null, true), a, true); expect(box(on, 'NotCompatibl').checked).toBe(true); expect(on.textContent).toContain('Not compatible');
    toggle(box(on, 'NotCompatibl'), false); expect(a.setFlag).toHaveBeenLastCalledWith('notCompatible', false);
    expect(box(statusBody(status([], null), a, false), 'NotCompatibl')).toBeNull();
  });
});
