import { describe, expect, it } from 'vitest';
import { autoImproveSkip, shouldAutoImprove } from '../../src/background/auto-improve';
import { DEFAULT_SETTINGS } from '../../src/shared/settings';
import type { JobStatus } from '../../src/shared/messages';

const st = (score: number | null, o: { cached?: boolean; nc?: boolean } = {}): JobStatus => ({ state: 'done', cached: !!o.cached, result: { overallScore: score }, flags: { notCompatible: !!o.nc } } as never);
const on = { ...DEFAULT_SETTINGS, autoImproveCv: true, acknowledgedPrivacy: true };

describe('shouldAutoImprove', () => {
  it('is off by default and defaults to threshold 65', () => {
    expect(DEFAULT_SETTINGS.autoImproveCv).toBe(false); expect(DEFAULT_SETTINGS.autoImproveCvMaxScore).toBe(65);
    expect(shouldAutoImprove({ ...DEFAULT_SETTINGS, acknowledgedPrivacy: true }, st(10), 'cv')).toBe(false);
  });
  it('runs at or below the threshold only', () => {
    expect(shouldAutoImprove(on, st(65), 'cv')).toBe(true);
    expect(shouldAutoImprove(on, st(40), 'cv')).toBe(true);
    expect(shouldAutoImprove(on, st(66), 'cv')).toBe(false);
    expect(shouldAutoImprove({ ...on, autoImproveCvMaxScore: 50 }, st(55), 'cv')).toBe(false);
  });
  it('skips cached results, missing score, NotCompatibl jobs, no CV, no privacy ack', () => {
    expect(shouldAutoImprove(on, st(30, { cached: true }), 'cv')).toBe(false);
    expect(shouldAutoImprove(on, st(null), 'cv')).toBe(false);
    expect(shouldAutoImprove(on, st(30, { nc: true }), 'cv')).toBe(false);
    expect(shouldAutoImprove(on, st(30), '  ')).toBe(false);
    expect(shouldAutoImprove({ ...on, acknowledgedPrivacy: false }, st(30), 'cv')).toBe(false);
  });
  it('reports why a skip happened and only notifies for fixable/surprising skips', () => {
    expect(autoImproveSkip(on, st(30), 'cv')).toBeNull();
    expect(autoImproveSkip(on, st(80), 'cv')).toMatchObject({ notify: false });
    expect(autoImproveSkip(on, st(30, { cached: true }), 'cv')).toMatchObject({ notify: false });
    expect(autoImproveSkip({ ...on, acknowledgedPrivacy: false }, st(30), 'cv')).toMatchObject({ notify: true });
    expect(autoImproveSkip(on, st(30), ' ')).toMatchObject({ notify: true });
    expect(autoImproveSkip(on, st(30, { nc: true }), 'cv')).toMatchObject({ notify: true });
    expect(autoImproveSkip(on, st(null), 'cv')).toMatchObject({ notify: true });
    expect(autoImproveSkip(on, st(80, { nc: true }), 'cv')).toMatchObject({ notify: false });
  });
});
