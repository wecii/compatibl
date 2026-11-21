import { spawn } from 'node:child_process';
import { HostError } from './common';

export interface ProcResult { stdout: string; stderr: string; code: number | null }
const MAX_OUT = 8 * 1024 * 1024;

/** Spawn without a shell; argv array only. Kills the whole process group on abort. */
export function runProcess(cmd: string, args: string[], o: { stdin?: string; cwd: string; env: NodeJS.ProcessEnv; signal: AbortSignal }): Promise<ProcResult> {
  return new Promise((resolve, reject) => {
    if (o.signal.aborted) return reject(new HostError('CANCELLED', 'cancelled'));
    const child = spawn(cmd, args, { cwd: o.cwd, env: o.env, shell: false, detached: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '', stderr = '', settled = false, killTimer: NodeJS.Timeout | undefined;
    const kill = (sig: NodeJS.Signals) => { try { process.kill(-child.pid!, sig); } catch { try { child.kill(sig); } catch { /* gone */ } } };
    const onAbort = () => { kill('SIGTERM'); killTimer = setTimeout(() => kill('SIGKILL'), 2000); killTimer.unref(); };
    o.signal.addEventListener('abort', onAbort, { once: true });
    const done = (fn: () => void) => { if (settled) return; settled = true; o.signal.removeEventListener('abort', onAbort); fn(); };
    child.stdout.on('data', (d) => { if (stdout.length < MAX_OUT) stdout += d; });
    child.stderr.on('data', (d) => { if (stderr.length < 64 * 1024) stderr += d; });
    child.on('error', (e) => done(() => reject(new HostError('CLI_ERROR', `failed to start CLI: ${e.message}`))));
    child.on('close', (code) => { if (killTimer) clearTimeout(killTimer); done(() => (o.signal.aborted ? reject(new HostError('CANCELLED', 'cancelled')) : resolve({ stdout, stderr, code }))); });
    child.stdin.on('error', () => { /* child exited early */ });
    child.stdin.end(o.stdin ?? '');
  });
}
