import type { ProviderId } from './constants';
import type { Weights } from './schemas';

export const DEFAULT_WEIGHTS: Weights = { technical: 0.35, experience: 0.2, responsibilities: 0.2, location: 0.15, language: 0.1 };

export interface Settings {
  provider: ProviderId;
  /** Claude model alias/ID (null = CLI default). */
  model: string | null;
  /** Codex model (null = Codex CLI default). Models are provider-specific, so they are stored separately. */
  codexModel: string | null;
  /** off: manual only. visible: auto-analyze visible jobs that have enough content. */
  autoAnalyze: 'off' | 'visible';
  concurrency: number; // 1..4 (also bounded in host)
  weights: Weights;
  /** Listing filter: dim jobs under this score (0 = off). */
  minScore: number;
  /** After a fresh analysis, automatically run "Improve CV" when the score is at or below autoImproveCvMaxScore. */
  autoImproveCv: boolean;
  autoImproveCvMaxScore: number; // 0..100
  acknowledgedPrivacy: boolean;
  enabled: boolean;
}
export const DEFAULT_SETTINGS: Settings = {
  provider: 'claude', model: 'haiku', codexModel: 'gpt-6-luna', autoAnalyze: 'off', concurrency: 2,
  weights: DEFAULT_WEIGHTS, minScore: 0, autoImproveCv: false, autoImproveCvMaxScore: 65, acknowledgedPrivacy: false, enabled: true,
};

/** The model setting that applies to the currently selected provider. */
export const activeModel = (s: Pick<Settings, 'provider' | 'model' | 'codexModel'>): string | null => (s.provider === 'codex' ? s.codexModel : s.model);
