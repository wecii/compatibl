import type { ProviderId } from './constants';
import type { Weights } from './schemas';

export const DEFAULT_WEIGHTS: Weights = { technical: 0.35, experience: 0.2, responsibilities: 0.2, location: 0.15, language: 0.1 };

export interface Settings {
  provider: ProviderId;
  model: string | null;
  /** off: manual only. visible: auto-analyze visible jobs that have enough content. */
  autoAnalyze: 'off' | 'visible';
  concurrency: number; // 1..4 (also bounded in host)
  weights: Weights;
  /** Listing filter: dim jobs under this score (0 = off). */
  minScore: number;
  acknowledgedPrivacy: boolean;
  enabled: boolean;
}
export const DEFAULT_SETTINGS: Settings = {
  provider: 'claude', model: 'haiku', autoAnalyze: 'off', concurrency: 2,
  weights: DEFAULT_WEIGHTS, minScore: 0, acknowledgedPrivacy: false, enabled: true,
};
