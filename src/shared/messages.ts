import type { ProviderInfo, ErrorCode } from './protocol';
import type { JobExtractionInput, JobMatchResult, NormalizedJob, UserProfile } from './schemas';
import type { Settings } from './settings';

export type JobStatus =
  | { state: 'not-analyzed' }
  | { state: 'queued' }
  | { state: 'analyzing'; stage: 'normalizing' | 'matching' }
  | { state: 'done'; result: JobMatchResult; job: NormalizedJob; cached: boolean }
  | { state: 'preliminary'; reason: string } // only listing metadata is available
  | { state: 'failed'; code: ErrorCode | 'NO_PROFILE' | 'PRIVACY_NOT_ACKNOWLEDGED'; message: string }
  | { state: 'no-profile' };

/** Messages sent to the background service worker (content scripts + options page). */
export type BgRequest =
  | { kind: 'getState' }
  | { kind: 'saveSettings'; settings: Partial<Settings> }
  | { kind: 'getProfile' }
  | { kind: 'saveProfile'; profile: UserProfile }
  | { kind: 'parseResume'; text: string }
  | { kind: 'discoverProviders' }
  | { kind: 'pingHost' }
  | { kind: 'openOptions' }
  | { kind: 'clearCache' }
  /** Returns cached status for jobs; enqueues nothing. */
  | { kind: 'lookup'; jobs: { key: string; input: JobExtractionInput }[] }
  /** Enqueue analysis. Higher priority first. force = reanalyze (bypass cache). */
  | { kind: 'analyze'; key: string; input: JobExtractionInput; priority: number; force?: boolean }
  | { kind: 'cancel'; key: string };

export interface StateInfo {
  settings: Settings;
  hasProfile: boolean;
  profileVersion: string | null;
  host: { connected: boolean; error: string | null };
}
export type BgResponse<T = unknown> = { ok: true; data: T } | { ok: false; error: { code: string; message: string } };

/** Pushed from background to content scripts (tabs.sendMessage). */
export interface StatusPush { kind: 'status'; key: string; status: JobStatus }
export interface SettingsPush { kind: 'settings'; settings: Settings; profileVersion: string | null }
export type BgPush = StatusPush | SettingsPush;

export type { ProviderInfo };
