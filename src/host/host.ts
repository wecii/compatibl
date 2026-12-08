import type { Readable, Writable } from 'node:stream';
import { PROTOCOL_VERSION } from '../shared/constants';
import { RequestSchema, type ErrorCode, type Request, type Response, type ResponseData } from '../shared/protocol';
import { HostError } from './common';
import { saveCoverLetter, saveCv, saveInterviewGuide, outputRoot } from './documents';
import { loadConfig, type HostConfig } from './config';
import { FrameDecoder, FrameError, MAX_OUTGOING_BYTES, encodeMessage } from './framing';
import { TaskQueue } from './queue';
import { createProviders, discoverAll, runTaskTraced } from './providers';

export const HOST_VERSION = '0.1.0';

export interface HostOptions { env?: NodeJS.ProcessEnv; config?: HostConfig; hostDir?: string | null; log?: (m: string) => void }

/** Run the host loop on the given streams. Resolves when input ends. Logs never include payloads. */
export function startHost(input: Readable, output: Writable, opts: HostOptions = {}): Promise<void> {
  const cfg = { ...loadConfig(opts.hostDir ?? null), ...(opts.config ?? {}) };
  // Browser-launched hosts have a bare environment: fill in the captured, non-secret provider settings (real env wins).
  const env = { ...(cfg.env ?? {}), ...(opts.env ?? process.env) };
  const log = opts.log ?? (() => {});
  const providers = createProviders(env, cfg);
  const queue = new TaskQueue(cfg.concurrency ?? 2, 50);
  const timeoutMs = cfg.timeoutMs ?? 120_000;
  const decoder = new FrameDecoder();

  const send = (r: Response) => {
    let buf = encodeMessage(r);
    if (buf.length - 4 > MAX_OUTGOING_BYTES) {
      buf = encodeMessage({ v: PROTOCOL_VERSION, id: r.id, ok: false, error: { code: 'INTERNAL', message: 'response too large for native messaging' } });
    }
    output.write(buf);
  };
  const fail = (id: string, code: ErrorCode, message: string) => send({ v: 1, id, ok: false, error: { code, message } });
  const succeed = (id: string, data: ResponseData) => send({ v: 1, id, ok: true, data });

  async function handle(req: Request) {
    try {
      switch (req.type) {
        case 'ping': return succeed(req.id, { type: 'pong', hostVersion: HOST_VERSION, node: process.version });
        case 'discover': return succeed(req.id, { type: 'discover', providers: await discoverAll(providers) });
        case 'cancel': return succeed(req.id, { type: 'cancel', cancelled: queue.cancel(req.target) });
        default: {
          const provider = providers[req.provider];
          const { data, trace } = await queue.enqueue(req.id, (signal) =>
            runTaskTraced(provider, req, signal, (prompt) => output.write(encodeMessage({ v: PROTOCOL_VERSION, id: req.id, event: 'start', provider: req.provider, model: req.model ?? null, prompt }))), req.type === 'interviewGuide' ? Math.max(timeoutMs, 420_000) : timeoutMs);
          if (req.type === 'tailorCv') return succeed(req.id, { type: 'tailorCv', result: data as never, provider: req.provider, trace, saved: await saveCv(req.job, data as never, { root: outputRoot(env, cfg), env, cfg }) });
          if (req.type === 'tailorCoverLetter') return succeed(req.id, { type: 'tailorCoverLetter', result: data as never, provider: req.provider, trace, saved: await saveCoverLetter(req.job, data as never, { root: outputRoot(env, cfg), env, cfg }) });
          if (req.type === 'interviewGuide') return succeed(req.id, { type: 'interviewGuide', result: data as never, provider: req.provider, trace, saved: await saveInterviewGuide(data as never, req.job, { root: outputRoot(env, cfg), env, cfg }) });
          return succeed(req.id, { type: req.type, result: data, provider: req.provider, trace } as ResponseData);
        }
      }
    } catch (e) {
      if (e instanceof HostError) return fail(req.id, e.code, e.message);
      log(`internal error: ${(e as Error).name}`);
      return fail(req.id, 'INTERNAL', 'internal host error');
    }
  }

  function onMessage(raw: unknown) {
    const parsed = RequestSchema.safeParse(raw);
    if (!parsed.success) {
      const id = typeof (raw as any)?.id === 'string' ? (raw as any).id : 'unknown';
      return fail(id, 'BAD_REQUEST', 'invalid request');
    }
    void handle(parsed.data);
  }

  return new Promise<void>((resolve) => {
    input.on('data', (chunk: Buffer) => {
      try { for (const m of decoder.push(chunk)) onMessage(m); }
      catch (e) { if (e instanceof FrameError) { fail('unknown', 'BAD_REQUEST', e.message); queue.cancelAll(); resolve(); } else throw e; }
    });
    const end = () => { queue.cancelAll(); resolve(); };
    input.on('end', end);
    input.on('close', end);
  });
}
