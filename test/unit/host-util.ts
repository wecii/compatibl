import { build } from 'esbuild';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FrameDecoder, encodeMessage } from '../../src/host/framing';

export const MOCK = path.resolve('test/mock-cli.mjs');

export async function buildHost(): Promise<string> {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'jm-host-'));
  const out = path.join(dir, 'host.mjs');
  await build({ entryPoints: ['src/host/main.ts'], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'silent',
    banner: { js: "import {createRequire as __cr} from 'node:module'; const require = __cr(import.meta.url);" } });
  return out;
}

export class HostClient {
  child: ChildProcess;
  private dec = new FrameDecoder();
  private waiters = new Map<string, (r: any) => void>();
  stderr = '';
  /** progress events (e.g. `start` with the prompt) received before the final response */
  events: any[] = [];
  constructor(hostFile: string, env: Record<string, string> = {}, config?: object) {
    if (config) writeFileSync(path.join(path.dirname(hostFile), 'config.json'), JSON.stringify(config));
    this.child = spawn(process.execPath, [hostFile], { env: { PATH: process.env.PATH, JOBMATCH_CLAUDE_PATH: MOCK, JOBMATCH_CODEX_PATH: MOCK, ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
    this.child.stdout!.on('data', (d) => { for (const m of this.dec.push(d) as any[]) { if (m.event) { this.events.push(m); continue; } this.waiters.get(m.id)?.(m); } });
    this.child.stderr!.on('data', (d) => (this.stderr += d));
  }
  /** Send; resolves with the response for req.id. */
  call(req: any): Promise<any> {
    return new Promise((res) => { this.waiters.set(req.id, res); this.child.stdin!.write(encodeMessage({ v: 1, ...req })); });
  }
  raw(buf: Buffer) { this.child.stdin!.write(buf); }
  close() { this.child.stdin!.end(); }
  kill() { this.child.kill(); }
}

export const jobInput = (description = 'Requirements:\n- 5 years TypeScript\n- Kubernetes\nNice to have:\n- Rust\nResponsibilities:\n- Build APIs') => ({
  platform: 'test', url: 'https://example.com/j/1', jobKey: '1', title: 'Engineer', company: 'Acme', location: 'Berlin', workModel: 'remote' as const,
  employmentType: null, seniority: null, salaryText: null, applyUrl: null, description, compensation: null,
});

export const normalizedJob = () => ({
  schemaVersion: 1 as const, id: 'j1', source: { platform: 'test', url: 'https://example.com/j/1', extractedAt: new Date().toISOString(), contentHash: 'h', applyUrl: null },
  metadata: { title: 'Engineer', company: 'Acme', descriptionLanguage: 'en', seniority: null, employmentType: null },
  location: { country: null, city: 'Berlin', workModel: 'remote' as const, remoteRestrictions: [] },
  requirements: {
    mustHave: [{ text: 'TypeScript', skills: ['typescript'], kind: 'skill' as const, explicit: true, evidence: 'TypeScript' }, { text: 'Kubernetes', skills: ['kubernetes'], kind: 'skill' as const, explicit: true, evidence: null }],
    niceToHave: [], languages: [], experience: [],
  },
  responsibilities: ['Build APIs'], compensation: { minimum: null, maximum: null, currency: null, period: null }, confidence: 0.8,
  fieldOrigin: {}, rawDescription: 'x',
});
export const profile = () => ({ skills: ['TypeScript', 'Python'], frameworks: [], cloudPlatforms: [], architectureExperience: [], industries: [], languages: [], preferredRoles: [], preferredLocations: [], preferredWorkModels: [], currentRole: 'Dev', yearsExperience: 6, seniority: '', summary: '', skillYears: {},
  salaryExpectation: { amount: null, currency: null, period: null }, hardConstraints: { allowedWorkModels: [], allowedCountries: [], minSalary: null, salaryCurrency: null, excludedKeywords: [], excludedCompanies: [] } });
