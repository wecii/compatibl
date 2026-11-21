import type { ProviderInfo, ErrorCode, Usage } from './protocol';
import type { ApplicationDocs, CvChange, JobExtractionInput, JobMatchResult, NormalizedJob, UserProfile } from './schemas';
import type { JobFlags } from './flags';
import type { FormData, FormQuestion } from './forms';
import type { Settings } from './settings';

export type JobStatus =
  | { state: 'not-analyzed' }
  | { state: 'queued' }
  | { state: 'analyzing'; stage: 'normalizing' | 'matching' }
  | { state: 'done'; result: JobMatchResult; job: NormalizedJob; cached: boolean; applied: boolean; flags: JobFlags }
  | { state: 'preliminary'; reason: string } // only listing metadata is available
  | { state: 'failed'; code: ErrorCode | 'NO_PROFILE' | 'PRIVACY_NOT_ACKNOWLEDGED'; message: string }
  | { state: 'no-profile' };

/** One exchange with the AI CLI, shown in the panel's "Show conversation" view. */
export interface ConvoStep {
  stage: 'normalize' | 'match';
  provider: string; model: string | null;
  startedAt: string;
  status: 'running' | 'done' | 'error';
  prompt: string | null;      // known as soon as the host starts the request
  response: string | null;    // raw structured output returned by the CLI
  usage: Usage | null;
  durationMs: number | null;
  error: string | null;
}

/** One row of the "Analyzed jobs" page. */
export interface AnalyzedRow { jobId: string; job: NormalizedJob; result: JobMatchResult; analyzedAt: string; applied: boolean; appliedAt: string | null; flags: JobFlags }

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
  | { kind: 'cancel'; key: string }
  | { kind: 'getConvo'; key: string }
  /** Analyzed jobs (current profile), newest analysis first. Extension pages only. */
  | { kind: 'listJobs' }
  | { kind: 'setApplied'; key: string; applied: boolean }
  /** Per-job flags: language (true/false = override, null = automatic) and notCompatible (true = set). */
  | { kind: 'setFlag'; key: string; flag: 'language' | 'notCompatible'; value: boolean | null }
  | { kind: 'openJobs' }
  /** Source CV / cover-letter template / notes / rules. Extension pages only. */
  | { kind: 'getDocs' }
  | { kind: 'saveDocs'; docs: ApplicationDocs }
  /** Generate a job-specific CV or cover letter from the stored docs + the job's analysis, and write it to disk via the host. */
  | { kind: 'tailor'; key: string; doc: TailorDoc }
  /** Applicant details + answer bank. Extension pages only. */
  | { kind: 'getForm' }
  | { kind: 'saveForm'; form: FormData }
  /** Draft answers to common application questions from the CV (extension pages only); the user reviews them before saving. */
  | { kind: 'draftAnswers' }
  /** Answer open-ended questions: answer bank first (AI picks the match), else an AI draft from the CV. The tab's URL/title identify the job. */
  | { kind: 'formAnswers'; questions: FormQuestion[] }
  /** The user kept an AI draft: remember it in the answer bank. */
  | { kind: 'saveAnswer'; question: string; answer: string };

export type TailorDoc = 'cv' | 'coverLetter';
export interface TailorOutcome {
  doc: TailorDoc; dir: string; files: string[];
  /** PDF page count (null = no PDF) and why the PDF is missing, if it is. */
  pages: number | null; pdfError: string | null;
  /** CV only: every edit, flagged when it needs the user's verification. */
  changes: CvChange[];
  /** Cover letter only: the points that were emphasized. */
  highlights: string[];
  notClaimed: string[];
}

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
export interface ConvoPush { kind: 'convo'; key: string; steps: ConvoStep[] }
export interface AppliedPush { kind: 'applied'; key: string; applied: boolean }
export type BgPush = StatusPush | SettingsPush | ConvoPush | AppliedPush;

export type { ProviderInfo };
