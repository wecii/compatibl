import type { AppStage } from './stages';
import type { ProviderInfo, ErrorCode, Usage } from './protocol';
import type { ApplicationDocs, CvChange, InterviewPrep, JobExtractionInput, JobMatchResult, NormalizedJob, UserProfile } from './schemas';
import type { JobFlags } from './flags';
import type { FormData, FormQuestion } from './forms';
import type { Settings } from './settings';
import type { SourceInfo } from './sources';

export type JobStatus =
  | { state: 'not-analyzed' }
  | { state: 'queued' }
  | { state: 'analyzing'; stage: 'normalizing' | 'matching' }
  | { state: 'done'; result: JobMatchResult; job: NormalizedJob; cached: boolean; applied: boolean; /** interview-process stage of an applied job */ stage?: AppStage | null; /** saved interview preparation, if any */ interviewPrep?: InterviewPrep | null; flags: JobFlags; /** saved recruiter-message draft, if any */ recruiterMessage?: string | null }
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
/** Server-side paging of the analyzed-jobs list (filters/sort are applied before slicing). */
export interface JobsQuery { filters: JobsFilters; sort: { key: 'recent' | 'score' | 'title' | 'company'; desc: boolean }; offset: number; limit: number }
export type JobsFilters = import('../jobs/filter').Filters;
export interface JobsPage {
  rows: AnalyzedRow[];
  /** Rows matching the filters (before paging). */
  total: number;
  /** All analyzed jobs, ignoring filters. */
  all: number;
  applied: number;
  /** applied jobs per stage */
  stages?: Partial<Record<AppStage, number>>;
  /** Applications per local calendar day, oldest first, ending today (zero-filled). */
  daily?: { day: string; count: number }[];
  /** Distinct values for the filter dropdowns (computed over all analyzed jobs). */
  options: Record<'platform' | 'company' | 'country' | 'city' | 'seniority' | 'employmentType' | 'workModel', string[]>;
}
export interface AnalyzedRow { jobId: string; job: NormalizedJob; result: JobMatchResult; analyzedAt: string; applied: boolean; appliedAt: string | null; stage?: AppStage | null; stageAt?: string | null; comments?: { id: string; text: string; at: string; editedAt?: string }[]; interviewPrep?: InterviewPrep | null; /** state of the interview-guide PDF */ interviewGuide?: { state: 'running' | 'done' | 'error'; at: string; file?: string; message?: string } | null; flags: JobFlags; recruiterMessage: string | null }

/** Messages sent to the background service worker (content scripts + options page). */
export type BgRequest =
  | { kind: 'getState' }
  | { kind: 'getActiveProfile' }
  | { kind: 'saveSettings'; settings: Partial<Settings> }
  | { kind: 'getProfile' }
  | { kind: 'saveProfile'; profile: UserProfile }
  | { kind: 'listProfiles' }
  | { kind: 'selectProfile'; id: string }
  | { kind: 'getActiveProfileId' }
  | { kind: 'createProfile'; name: string; profile: UserProfile }
  | { kind: 'deleteProfile'; id: string }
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
  | { kind: 'listJobs'; query?: JobsQuery }
  | { kind: 'createManualJob'; title: string; company: string; description: string; salary: string; stage: AppStage | null }
  | { kind: 'setApplied'; key: string; applied: boolean }
  | { kind: 'setStage'; key: string; stage: AppStage | null }
  | { kind: 'addApplicationComment'; key: string; text: string }
  | { kind: 'updateApplicationComment'; key: string; commentId: string; text: string }
  | { kind: 'deleteApplicationComment'; key: string; commentId: string }
  /** Per-job flags: language (true/false = override, null = automatic) and notCompatible (true = set). */
  | { kind: 'setFlag'; key: string; flag: 'language' | 'notCompatible'; value: boolean | null }
  | { kind: 'openJobs' }
  /** Source CV / cover-letter template / notes / rules. Extension pages only. */
  | { kind: 'getDocs' }
  | { kind: 'saveDocs'; docs: ApplicationDocs }
  | { kind: 'getProfileDocs'; id: string }
  | { kind: 'saveProfileDocs'; id: string; docs: ApplicationDocs }
  /** Generate a job-specific CV or cover letter from the stored docs + the job's analysis, and write it to disk via the host. */
  | { kind: 'tailor'; key: string; doc: TailorDoc }
  /** Draft (never send) a short message to the recruiter for a job the user applied to. Returns the text. */
  /** Interview preparation (attention points, tips, keywords) for a job the user applied to; saved locally. */
  | { kind: 'interviewPrep'; key: string }
  /** Sources (extension pages only): list with last run, scan all / some (runs in the background), toggle the daily scan. */
  | { kind: 'listSources' }
  | { kind: 'runSources'; ids?: string[] }
  | { kind: 'setSourceDaily'; id: string; daily: boolean }
  /** content script of a scan tab → background (progress of the running scan) */
  | { kind: 'scrapeProgress'; id: string; collected: number; total: number; found: number }
  /** (Re)build the interview preparation PDF in <output>/Get-Ready/ (asked for when a job is marked Invited). */
  | { kind: 'interviewGuide'; key: string; /** title of the person interviewing (default "Recruiter") */ interviewer?: string }
  | { kind: 'recruiterMessage'; key: string; /** optional instruction from the user for this draft */ note?: string }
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
export interface ProfileSummary { id: string; name: string; profile: UserProfile; active: boolean }
export type BgResponse<T = unknown> = { ok: true; data: T } | { ok: false; error: { code: string; message: string } };

/** Pushed from background to content scripts (tabs.sendMessage). */
export interface StatusPush { kind: 'status'; key: string; status: JobStatus }
export interface SettingsPush { kind: 'settings'; settings: Settings; profileVersion: string | null }
export interface ConvoPush { kind: 'convo'; key: string; steps: ConvoStep[] }
export interface AppliedPush { kind: 'applied'; key: string; applied: boolean; stage?: AppStage | null }
/** Progress of the automatic "Improve CV" run that follows an analysis (see Settings.autoImproveCv). */
export interface TailorPush { kind: 'tailor'; key: string; doc: TailorDoc; state: { state: 'running' } | { state: 'done'; outcome: TailorOutcome } | { state: 'error'; message: string } }
export interface ScrapePush { kind: 'scrape'; id: string; maxJobs: number; scrollPasses: number; skipTitles: string[] }
export interface ExtractPush { kind: 'extractJob' }
export type BgPush = StatusPush | SettingsPush | ConvoPush | AppliedPush | TailorPush | ScrapePush | ExtractPush;
export type { SourceInfo };

export type { ProviderInfo };
