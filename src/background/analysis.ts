import { computeMatch } from '../shared/matching';
import type { ConvoStep, JobStatus } from '../shared/messages';
import type { Trace } from '../shared/protocol';
import { buildNormalizedJob, hasEnoughContent, inputContentHash } from '../shared/normalize';
import type { JobExtractionInput, JobMatchResult, NormalizedJob, UserProfile } from '../shared/schemas';
import { activeModel, type Settings } from '../shared/settings';
import { HostError, type NativeClient } from './native';
import * as store from './store';
import { isApplied, getStage } from './applications';
import { getStoredFlags } from './flags';
import { getRecruiterMessages } from './recruiter-messages';
import { getInterviewPreps } from './interview-prep';
import { applyFlags, languageBlockers, makeFlags } from '../shared/flags';

interface Task {
  key: string; input: JobExtractionInput; priority: number; force: boolean;
  reqIds: Set<string>; cancelled: boolean; seq: number;
}
type Emit = (key: string, status: JobStatus) => void;
type EmitConvo = (key: string, steps: ConvoStep[]) => void;

export interface Ctx { settings: Settings; profile: { profile: UserProfile; version: string } | null }

/** Priority queue with dedupe, bounded concurrency and cancellation. */
export class AnalysisManager {
  private queue: Task[] = [];
  private running = new Map<string, Task>();
  private seq = 0;
  private convos = new Map<string, ConvoStep[]>();
  constructor(private native: NativeClient, private getCtx: () => Promise<Ctx>, private emit: Emit, private emitConvo: EmitConvo = () => {}) {}

  /** Latest conversation for a job (memory, falling back to chrome.storage.session; never persisted to disk). */
  async getConvo(key: string): Promise<ConvoStep[]> {
    const m = this.convos.get(key); if (m) return m;
    try { const { convos } = (await chrome.storage.session.get('convos')) as { convos?: Record<string, ConvoStep[]> }; return convos?.[key] ?? []; } catch { return []; }
  }
  private async persistConvo(key: string) {
    try {
      const { convos } = (await chrome.storage.session.get('convos')) as { convos?: Record<string, ConvoStep[]> };
      const all = { ...(convos ?? {}), [key]: this.convos.get(key) ?? [] };
      const keys = Object.keys(all); for (const k of keys.slice(0, Math.max(0, keys.length - 12))) delete all[k]; // keep the 12 most recent jobs
      await chrome.storage.session.set({ convos: all });
    } catch { /* storage.session unavailable (tests) */ }
  }
  /** Run one host request while recording prompt (as soon as it starts) → response/usage (when done). */
  private async traced<T extends 'normalizeJob' | 'analyzeMatch'>(key: string, stage: ConvoStep['stage'], provider: string, model: string | null, id: string, req: Parameters<NativeClient['request']>[0]) {
    const steps = [...(this.convos.get(key)?.filter((s) => s.stage !== stage) ?? [])];
    const step: ConvoStep = { stage, provider, model, startedAt: new Date().toISOString(), status: 'running', prompt: null, response: null, usage: null, durationMs: null, error: null };
    steps.push(step); this.convos.set(key, steps); this.emitConvo(key, steps);
    try {
      const res = await this.native.request<T>({ ...req, id } as never, 180_000, (e) => { step.prompt = e.prompt; this.emitConvo(key, steps); });
      const tr = (res as { trace?: Trace }).trace;
      Object.assign(step, { status: 'done', prompt: tr?.prompt ?? step.prompt, response: tr?.response ?? null, usage: tr?.usage ?? null, durationMs: tr?.durationMs ?? null });
      return res;
    } catch (e) { Object.assign(step, { status: 'error', error: (e as Error).message }); throw e; }
    finally { this.emitConvo(key, steps); void this.persistConvo(key); }
  }

  private hint(key: string, input: JobExtractionInput) { return { jobId: key, url: input.url || null, applyUrl: input.applyUrl, title: input.title, company: input.company }; }

  /** Same job id → remembered alias → URL/title+company alias. An alias hit is remembered, so a listing card (no apply URL / full text) shows the score without opening the job first. */
  private async resolveLoose(key: string, input: JobExtractionInput, settings: Awaited<ReturnType<AnalysisManager['getCtx']>>['settings'], profile: NonNullable<Awaited<ReturnType<AnalysisManager['getCtx']>>['profile']>) {
    const own = await store.getLatestResolved(key, settings, profile);
    if (own) return own;
    const target = await store.getAliasTarget(key);
    const viaAlias = target ? await store.getLatestResolved(target, settings, profile) : null;
    if (viaAlias) return viaAlias;
    const found = await store.findAliasResolved(this.hint(key, input), settings, profile);
    if (found) await store.putAlias(key, found.result.jobId).catch(() => undefined);
    return found;
  }

  /** The candidate's raw base CV / notes: the structured profile has no education and can miss skills, so the match must also read the source text. */
  private async cvContext(): Promise<{ cvText?: string; notes?: string }> {
    const docs = await store.getDocs().catch(() => null);
    const cvText = docs?.baseCv.trim().slice(0, 60000); const notes = docs?.candidateNotes?.trim().slice(0, 20000);
    return { ...(cvText ? { cvText } : {}), ...(notes ? { notes } : {}) };
  }

  /** Cached status only; never starts AI work. */
  async lookup(key: string, input: JobExtractionInput): Promise<JobStatus> {
    if (this.running.has(key)) return { state: 'analyzing', stage: 'matching' };
    if (this.queue.some((t) => t.key === key)) return { state: 'queued' };
    const { settings, profile } = await this.getCtx();
    if (!profile) return { state: 'no-profile' };
    const wh = await store.weightsHash(settings.weights);
    try {
      if (hasEnoughContent(input)) {
        const hash = await inputContentHash(input);
        const aKey = store.analysisKey(key, hash, profile.version);
        const m = await store.getMatch(store.matchKey(aKey, wh));
        const job = await store.getJob(key, hash);
        if (m && job) return this.done(key, job, m, true, profile);
        // weights changed only → recompute deterministically from stored AI analysis
        const an = job && (await store.getAnalysis(aKey));
        if (job && an) return this.finish(job, profile, an, settings, aKey, wh, true);
        // content differs from what was analyzed (other source text, e.g. fetched/external apply page) → match by job id, then alias
        const x = await this.resolveLoose(key, input, settings, profile);
        if (x) return this.done(key, x.job, x.result, true, profile);
      } else {
        // Job ids are unique per platform, so no title comparison (card and detail titles differ in whitespace/suffixes).
        const x = await this.resolveLoose(key, input, settings, profile);
        if (x) return this.done(key, x.job, x.result, true, profile);
        return { state: 'preliminary', reason: 'Only listing metadata is available. Open the job to analyze it.' };
      }
    } catch (e) { return { state: 'failed', code: 'INTERNAL', message: `Cache error: ${(e as Error).message}` }; }
    return { state: 'not-analyzed' };
  }

  enqueue(key: string, input: JobExtractionInput, priority: number, force: boolean, reqId: string) {
    const existing = this.queue.find((t) => t.key === key) ?? this.running.get(key);
    if (existing) { existing.priority = Math.max(existing.priority, priority); existing.reqIds.add(reqId); existing.force ||= force; this.emit(key, this.running.has(key) ? { state: 'analyzing', stage: 'normalizing' } : { state: 'queued' }); return; }
    this.queue.push({ key, input, priority, force, reqIds: new Set([reqId]), cancelled: false, seq: this.seq++ });
    this.emit(key, { state: 'queued' });
    void this.pump();
  }

  cancel(key: string) {
    const qi = this.queue.findIndex((t) => t.key === key);
    if (qi >= 0) { this.queue.splice(qi, 1); this.emit(key, { state: 'not-analyzed' }); }
    const r = this.running.get(key);
    if (r) { r.cancelled = true; for (const id of r.reqIds) { this.native.cancel(id); this.native.cancel(`${id}:m`); } }
  }

  private async pump() {
    const { settings } = await this.getCtx();
    while (this.running.size < settings.concurrency && this.queue.length) {
      this.queue.sort((a, b) => b.priority - a.priority || a.seq - b.seq);
      const t = this.queue.shift()!;
      this.running.set(t.key, t);
      void this.run(t).finally(() => { this.running.delete(t.key); void this.pump(); });
    }
  }

  private async run(t: Task) {
    const status = await this.execute(t).catch((e): JobStatus => {
      if (t.cancelled || (e instanceof HostError && e.code === 'CANCELLED')) return { state: 'not-analyzed' };
      if (e instanceof HostError) return { state: 'failed', code: e.code, message: e.message };
      return { state: 'failed', code: 'INTERNAL', message: (e as Error).message };
    });
    this.emit(t.key, status);
  }

  private async execute(t: Task): Promise<JobStatus> {
    const { settings, profile } = await this.getCtx();
    if (!profile) return { state: 'no-profile' };
    if (!settings.acknowledgedPrivacy) return { state: 'failed', code: 'PRIVACY_NOT_ACKNOWLEDGED', message: 'Open the extension settings and acknowledge that job/profile data is sent to your AI provider.' };
    if (!hasEnoughContent(t.input)) return { state: 'preliminary', reason: 'Only listing metadata is available. Open the job to analyze it.' };

    const hash = await inputContentHash(t.input);
    const wh = await store.weightsHash(settings.weights);
    const aKey = store.analysisKey(t.key, hash, profile.version);
    const mKey = store.matchKey(aKey, wh);
    if (!t.force) {
      const m = await store.getMatch(mKey); const j = m && (await store.getJob(t.key, hash));
      if (m && j) return this.done(t.key, j, m, true, profile);
    }
    this.convos.delete(t.key); // a new run starts a fresh conversation view
    // 1. normalise (only when content changed / forced)
    let job = t.force ? null : await store.getJob(t.key, hash);
    if (!job) {
      this.emit(t.key, { state: 'analyzing', stage: 'normalizing' });
      const id = [...t.reqIds][0];
      const res = await this.traced<'normalizeJob'>(t.key, 'normalize', settings.provider, activeModel(settings), id, { type: 'normalizeJob', provider: settings.provider, model: activeModel(settings), input: t.input });
      if (t.cancelled) throw new HostError('CANCELLED', 'cancelled');
      job = await buildNormalizedJob(t.key, t.input, res.result);
      await store.putJob(job);
    }
    // 2. AI-assisted match analysis
    let analysis = t.force ? null : await store.getAnalysis(aKey);
    if (!analysis) {
      this.emit(t.key, { state: 'analyzing', stage: 'matching' });
      const res = await this.traced<'analyzeMatch'>(t.key, 'match', settings.provider, activeModel(settings), [...t.reqIds][0] + ':m', { type: 'analyzeMatch', provider: settings.provider, model: activeModel(settings), job, profile: profile.profile, ...(await this.cvContext()) });
      if (t.cancelled) throw new HostError('CANCELLED', 'cancelled');
      analysis = res.result;
      await store.putAnalysis(aKey, job.id, profile.version, analysis);
    }
    // 3. deterministic score
    return this.finish(job, profile, analysis, settings, aKey, wh, false);
  }

  private async finish(job: NormalizedJob, profile: { profile: UserProfile; version: string }, analysis: Parameters<typeof computeMatch>[2], settings: Settings, aKey: string, wh: string, cached: boolean): Promise<JobStatus> {
    const result: JobMatchResult = computeMatch(job, profile.profile, analysis, { weights: settings.weights, profileVersion: profile.version });
    await store.putMatch(store.matchKey(aKey, wh), wh, result);
    return this.done(job.id, job, result, cached, profile);
  }

  /** The one place a finished status is built: stored result + the user's flags (language / NotCompatibl) + applied. */
  private async done(key: string, job: NormalizedJob, result: JobMatchResult, cached: boolean, profile: { profile: UserProfile; version: string }): Promise<JobStatus> {
    const flags = makeFlags(languageBlockers(job, profile.profile), (await getStoredFlags(profile.version))[key]);
    return { state: 'done', result: applyFlags(result, flags), job, cached, applied: await isApplied(key, profile.version), stage: await getStage(key, profile.version), interviewPrep: (await getInterviewPreps(profile.version))[key] ?? null, flags, recruiterMessage: (await getRecruiterMessages(profile.version))[key] ?? null };
  }

  /** Re-emit the finished status of a job after one of its flags changed (no AI, no re-analysis). */
  async refresh(key: string) {
    const { settings, profile } = await this.getCtx(); if (!profile) return;
    const x = await store.getLatestResolved(key, settings, profile);
    if (x) this.emit(key, await this.done(key, x.job, x.result, true, profile));
  }
}
