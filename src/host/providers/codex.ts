/**
 * Codex CLI provider. UNVERIFIED: codex is not installed on the development machine; the argv
 * below is written from the official `codex exec` documentation (non-interactive mode,
 * --sandbox read-only, --output-schema, --output-last-message, prompt from stdin via `-`).
 * Run `npm run test:integration` on a machine with codex to verify.
 */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import type { ProviderInfo } from '../../shared/protocol';
import { HostError } from '../common';
import { childEnv, resolveExecutable, type HostConfig } from '../config';
import { runProcess } from '../proc';
import type { AIProvider, RunOptions, Task } from './types';

export function buildCodexArgs(o: { schemaFile: string; outFile: string; model?: string | null }): string[] {
  const args = ['exec', '--sandbox', 'read-only', '--skip-git-repo-check', '--ephemeral', '--color', 'never',
    '--output-schema', o.schemaFile, '--output-last-message', o.outFile];
  if (o.model && /^[\w.\-:]+$/.test(o.model)) args.push('-m', o.model);
  args.push('-'); // read prompt from stdin
  return args;
}

const AUTH_RE = /(not logged in|codex login|please log ?in|authenticat|unauthori[sz]ed|\b401\b|api key)/i;

export class CodexProvider implements AIProvider {
  id = 'codex' as const;
  constructor(private env: NodeJS.ProcessEnv, private cfg: HostConfig) {}
  private exe() { return resolveExecutable('codex', this.env, this.cfg); }

  async discover(): Promise<ProviderInfo> {
    const p = this.exe();
    if (!p) return { id: 'codex', available: false, path: null, version: null, detail: 'codex executable not found (set JOBMATCH_CODEX_PATH or config.json codexPath)' };
    const version = await new Promise<string | null>((res) =>
      execFile(p, ['--version'], { timeout: 8000, env: childEnv(this.env), shell: false }, (e, out) => res(e ? null : out.trim().slice(0, 100))));
    return { id: 'codex', available: version !== null, path: p, version, detail: version ? null : 'failed to run --version' };
  }
  async isAvailable() { return (await this.discover()).available; }

  async run(_task: Task, prompt: string, jsonSchema: Record<string, unknown>, signal: AbortSignal, opts: RunOptions = {}) {
    const exe = this.exe();
    if (!exe) throw new HostError('PROVIDER_UNAVAILABLE', 'codex executable not found');
    const dir = await mkdtemp(path.join(os.tmpdir(), 'jobmatch-codex-'));
    const schemaFile = path.join(dir, 'schema.json'), outFile = path.join(dir, 'out.json');
    const work = path.join(dir, 'cwd');
    try {
      await writeFile(schemaFile, JSON.stringify(jsonSchema));
      await (await import('node:fs/promises')).mkdir(work);
      const r = await runProcess(exe, buildCodexArgs({ schemaFile, outFile, model: opts.model }), { stdin: prompt, cwd: work, env: childEnv(this.env), signal });
      if (r.code !== 0) {
        if (AUTH_RE.test(r.stderr + r.stdout)) throw new HostError('AUTH_REQUIRED', 'Codex CLI is not authenticated. Run `codex login` in a terminal.');
        throw new HostError('CLI_ERROR', `codex exited with code ${r.code}: ${r.stderr.slice(0, 200)}`);
      }
      let text: string;
      try { text = await readFile(outFile, 'utf8'); } catch { throw new HostError('INVALID_OUTPUT', 'codex produced no output file'); }
      try { return JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch { throw new HostError('INVALID_OUTPUT', 'codex output is not JSON'); }
    } finally { rm(dir, { recursive: true, force: true }).catch(() => {}); }
  }
}
