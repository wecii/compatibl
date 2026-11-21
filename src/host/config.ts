import { existsSync, readFileSync, accessSync, constants, statSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

export interface HostConfig { claudePath?: string; codexPath?: string; timeoutMs?: number; concurrency?: number; /** absolute folder for generated CVs / cover letters (default ~/Documents/Compatibl) */ outputDir?: string; /** absolute path of a Chrome/Edge/Chromium binary used to render PDFs (auto-detected when unset) */ browserPath?: string; /** non-secret provider env captured by `npm run setup` (e.g. CLAUDE_CODE_USE_BEDROCK, AWS_PROFILE) */ env?: Record<string, string> }

export function loadConfig(hostDir: string | null): HostConfig {
  if (!hostDir) return {};
  try {
    const p = path.join(hostDir, 'config.json');
    if (!existsSync(p)) return {};
    const j = JSON.parse(readFileSync(p, 'utf8'));
    return typeof j === 'object' && j ? j : {};
  } catch { return {}; }
}

export function commonDirs(): string[] {
  const h = homedir();
  return [path.join(h, '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin', path.join(h, '.npm-global/bin'), path.join(h, '.claude/local'), '/usr/bin', '/bin'];
}

function isExec(p: string) {
  try { if (!statSync(p).isFile()) return false; accessSync(p, constants.X_OK); return true; } catch { return false; }
}

/** Resolve a provider executable: env override → config → PATH + common dirs. Never from a request. */
export function resolveExecutable(name: 'claude' | 'codex', env: NodeJS.ProcessEnv, cfg: HostConfig): string | null {
  const override = name === 'claude' ? env.JOBMATCH_CLAUDE_PATH : env.JOBMATCH_CODEX_PATH;
  const fromCfg = name === 'claude' ? cfg.claudePath : cfg.codexPath;
  for (const c of [override, fromCfg]) if (c && path.isAbsolute(c) && isExec(c)) return c;
  const dirs = [...(env.PATH ?? '').split(path.delimiter).filter(Boolean), ...commonDirs()];
  for (const d of dirs) { const p = path.join(d, name); if (isExec(p)) return p; }
  return null;
}

const ENV_ALLOW = new Set(['PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'TMPDIR', 'LANG', 'TERM', 'NODE_EXTRA_CA_CERTS', 'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'http_proxy', 'https_proxy', 'no_proxy', 'SSL_CERT_FILE', 'MOCK_MODE', 'MOCK_DELAY_MS']);
const ENV_PREFIX = ['LC_', 'XDG_', 'ANTHROPIC_', 'CLAUDE_', 'AWS_', 'CODEX_', 'OPENAI_', 'CLOUD_ML_', 'GOOGLE_', 'MOCK_'];

/** Minimal environment for child CLIs (allowlist + auth prefixes). */
export function childEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(env)) {
    if (v == null) continue;
    if (ENV_ALLOW.has(k) || ENV_PREFIX.some((p) => k.startsWith(p))) out[k] = v;
  }
  // CLIs are often node scripts with `#!/usr/bin/env node`; browsers launch us with a tiny PATH.
  const extra = [path.dirname(process.execPath), ...commonDirs()];
  out.PATH = [...new Set([...(out.PATH ?? '').split(path.delimiter).filter(Boolean), ...extra])].join(path.delimiter);
  return out;
}
