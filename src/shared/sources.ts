/**
 * Job sources scanned by "Fetch today's jobs". Sources are NOT user-editable: each one is added here in code together with its
 * scrape flow (the site adapter that matches the URL reads the cards and job texts; the URL itself carries the "today" filter,
 * e.g. LinkedIn `f_TPR=r86400` = last 24 hours).
 */
export interface SourceDef {
  id: string;
  name: string;
  /** results page that lists the day's jobs */
  url: string;
  /** JSON API flow (agents.md of the site): jobs first seen today (in `dayTimeZone`) via `<baseUrl>/jobs?since=…`; descriptions come from the API, jobs without one are read from their own page */
  api?: { baseUrl: string; dayTimeZone: string; /** optional server-side filters: role, level, work_mode (comma separated) */ query?: Record<string, string> };
  /** automatic daily scan: once per day from `hour` o'clock in `timeZone` (browser must be running) */
  schedule?: { timeZone: string; hour: number };
  /** most jobs read per scan (default 40) */
  maxJobs?: number;
  /** how many times the list is scrolled to load more cards (default 6) */
  scrollPasses?: number;
  /** cards whose title contains one of these fragments (case-insensitive) are skipped before reading/analyzing = no AI tokens spent */
  skipTitles?: string[];
}
export const SOURCES: SourceDef[] = [
  {
    id: 'daily-berlin-jobs', name: 'Daily Berlin Jobs', url: 'https://daily-berlin-jobs.vercel.app/',
    api: { baseUrl: 'https://daily-berlin-jobs.vercel.app/api/v1', dayTimeZone: 'Europe/Berlin' },
    schedule: { timeZone: 'Europe/Istanbul', hour: 21 },
    maxJobs: 60,
  },
];

export interface SourceRun { state: 'running' | 'done' | 'error'; startedAt: string; finishedAt: string | null; found: number; collected: number; total: number; queued: number; message: string | null }
export interface SourceInfo extends SourceDef { run: SourceRun | null; /** scanned automatically once a day */ daily: boolean }

/** content script → background while a scan runs (also keeps the service worker alive) and the final summary. */
/** A job page's extracted content, returned by the scan tab's content script. */
export interface ExtractedJob { key: string; input: import('./schemas').JobExtractionInput }
export interface ScrapeSummary { found: number; queued: number; message: string | null }
