import { mkdtemp, rm } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import type { ProviderInfo, Usage } from '../../shared/protocol';
import { HostError } from '../common';
import { childEnv, resolveExecutable, type HostConfig } from '../config';
import { runProcess } from '../proc';
import type { AIProvider, RunOptions, Task } from './types';

/**
 * Claude Code argv (verified against claude 2.1.329). The prompt goes on stdin, never in argv.
 * `--tools ""` disables every built-in tool; MCP/settings/slash commands are not loaded.
 */
export function buildClaudeArgs(jsonSchema: Record<string, unknown>, model?: string | null, research = false): string[] {
  // research = web lookup only (WebSearch/WebFetch): no shell, no file access.
  const args = ['-p', '--output-format', 'json', '--tools', research ? 'WebSearch,WebFetch' : '', ...(research ? ['--allowedTools', 'WebSearch,WebFetch'] : []), '--json-schema', JSON.stringify(jsonSchema),
    '--no-session-persistence', '--disable-slash-commands', '--strict-mcp-config', '--setting-sources', ''];
  if (model && /^[\w.\-:\[\]]+$/.test(model)) args.push('--model', model);
  return args;
}

const AUTH_RE = /(\/login|please run .*login|not logged in|invalid api key|authenticat|unauthori[sz]ed|\b401\b|credentials|expired)/i;

export function parseClaudeEnvelope(stdout: string, stderr: string, code: number | null): unknown {
  let env: any;
  try { env = JSON.parse(stdout.trim()); } catch {
    if (AUTH_RE.test(stdout + stderr)) throw new HostError('AUTH_REQUIRED', 'Claude CLI is not authenticated. Run `claude` and /login in a terminal.');
    throw new HostError('CLI_ERROR', `claude exited with code ${code} and unparsable output`);
  }
  const text = typeof env?.result === 'string' ? env.result : '';
  if (env?.is_error || (code !== 0 && code !== null)) {
    if (AUTH_RE.test(text + stderr) || env?.api_error_status === 401) throw new HostError('AUTH_REQUIRED', 'Claude CLI is not authenticated. Run `claude` and /login in a terminal.');
    throw new HostError('CLI_ERROR', `claude reported an error: ${text.slice(0, 200) || stderr.slice(0, 200) || 'unknown'}`);
  }
  if (env?.structured_output && typeof env.structured_output === 'object') return env.structured_output;
  try { return JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch {
    throw new HostError('INVALID_OUTPUT', 'claude returned no structured output');
  }
}

/** Token/cost usage from the claude JSON envelope (null when absent). */
export function parseClaudeUsage(stdout: string): Usage | null {
  try {
    const env = JSON.parse(stdout.trim()); const u = env?.usage;
    if (!u || typeof u !== 'object') return null;
    const n = (x: unknown) => (typeof x === 'number' && isFinite(x) ? x : 0);
    return { inputTokens: n(u.input_tokens), outputTokens: n(u.output_tokens), cacheReadTokens: n(u.cache_read_input_tokens), cacheCreationTokens: n(u.cache_creation_input_tokens), costUsd: typeof env.total_cost_usd === 'number' ? env.total_cost_usd : null };
  } catch { return null; }
}

export class ClaudeProvider implements AIProvider {
  id = 'claude' as const;
  constructor(private env: NodeJS.ProcessEnv, private cfg: HostConfig) {}
  private exe() { return resolveExecutable('claude', this.env, this.cfg); }

  async discover(): Promise<ProviderInfo> {
    const p = this.exe();
    if (!p) return { id: 'claude', available: false, path: null, version: null, detail: 'claude executable not found (set JOBMATCH_CLAUDE_PATH or config.json claudePath)' };
    const version = await new Promise<string | null>((res) =>
      execFile(p, ['--version'], { timeout: 8000, env: childEnv(this.env), shell: false }, (e, out) => res(e ? null : out.trim().slice(0, 100))));
    return { id: 'claude', available: version !== null, path: p, version, detail: version ? null : 'failed to run --version' };
  }
  async isAvailable() { return (await this.discover()).available; }

  async run(_task: Task, prompt: string, jsonSchema: Record<string, unknown>, signal: AbortSignal, opts: RunOptions = {}) {
    const exe = this.exe();
    if (!exe) throw new HostError('PROVIDER_UNAVAILABLE', 'claude executable not found');
    const cwd = await mkdtemp(path.join(os.tmpdir(), 'jobmatch-claude-'));
    try {
      const r = await runProcess(exe, buildClaudeArgs(jsonSchema, opts.model, opts.research), { stdin: prompt, cwd, env: childEnv(this.env), signal });
      const usage = parseClaudeUsage(r.stdout); if (usage) opts.onUsage?.(usage);
      return parseClaudeEnvelope(r.stdout, r.stderr, r.code);
    } finally { rm(cwd, { recursive: true, force: true }).catch(() => {}); }
  }
}
