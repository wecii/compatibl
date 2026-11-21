import { computeMatch } from '../shared/matching';
import type { JobStatus } from '../shared/messages';
import { buildNormalizedJob, hasEnoughContent, inputContentHash } from '../shared/normalize';
import type { JobExtractionInput, JobMatchResult, NormalizedJob, UserProfile } from '../shared/schemas';
import type { Settings } from '../shared/settings';
import { HostError, type NativeClient } from './native';
import * as store from './store';

interface Task {
  key: string; input: JobExtractionInput; priority: number; force: boolean;
  reqIds: Set<string>; cancelled: boolean; seq: number;
}
type Emit = (key: string, status: JobStatus) => void;

export interface Ctx { settings: Settings; profile: { profile: UserProfile; version: string } | null }

/** Priority queue with dedupe, bounded concurrency and cancellation. */
export class AnalysisManager {
  private queue: Task[] = [];
  private running = new Map<string, Task>();
  private seq = 0;
  constructor(private native: NativeClient, private getCtx: () => Promise<Ctx>, private emit: Emit) {}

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
        if (m && job) return { state: 'done', result: m, job, cached: true };
        // weights changed only → recompute deterministically from stored AI analysis
        const an = job && (await store.getAnalysis(aKey));
        if (job && an) return this.finish(job, profile, an, settings, aKey, wh, true);
      } else {
        const m = await store.getLatestMatch(key, profile.version, wh);
        const job = m && (await store.getLatestJob(key));
        if (m && job && sameTitle(job.metadata.title, input.title)) return { state: 'done', result: m, job, cached: true };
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
    if (r) { r.cancelled = true; for (const id of r.reqIds) this.native.cancel(id); }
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
      if (m && j) return { state: 'done', result: m, job: j, cached: true };
    }
    // 1. normalise (only when content changed / forced)
    let job = t.force ? null : await store.getJob(t.key, hash);
    if (!job) {
      this.emit(t.key, { state: 'analyzing', stage: 'normalizing' });
      const id = [...t.reqIds][0];
      const res = await this.native.request<'normalizeJob'>({ type: 'normalizeJob', id, provider: settings.provider, model: settings.model, input: t.input });
      if (t.cancelled) throw new HostError('CANCELLED', 'cancelled');
      job = await buildNormalizedJob(t.key, t.input, res.result);
      await store.putJob(job);
    }
    // 2. AI-assisted match analysis
    let analysis = t.force ? null : await store.getAnalysis(aKey);
    if (!analysis) {
      this.emit(t.key, { state: 'analyzing', stage: 'matching' });
      const res = await this.native.request<'analyzeMatch'>({ type: 'analyzeMatch', provider: settings.provider, model: settings.model, job, profile: profile.profile });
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
    return { state: 'done', result, job, cached };
  }
}
const sameTitle = (a: string, b: string | null) => !b || a.trim().toLowerCase() === b.trim().toLowerCase();
