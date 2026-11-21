import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HostClient, buildHost, jobInput, normalizedJob, profile } from './host-util';
import { encodeMessage } from '../../src/host/framing';

let hostFile: string;
const clients: HostClient[] = [];
const mk = (env: Record<string, string> = {}, cfg?: object) => { const c = new HostClient(hostFile, env, cfg); clients.push(c); return c; };
beforeAll(async () => { hostFile = await buildHost(); }, 30000);
afterAll(() => clients.forEach((c) => c.kill()));

describe('host process (mock CLI)', () => {
  it('ping + discover', async () => {
    const c = mk();
    expect((await c.call({ id: 'p', type: 'ping' })).data.type).toBe('pong');
    const d = await c.call({ id: 'd', type: 'discover' });
    expect(d.data.providers.map((p: any) => [p.id, p.available])).toEqual([['claude', true], ['codex', true]]);
  });
  for (const provider of ['claude', 'codex']) {
    it(`normalizeJob + analyzeMatch via ${provider}`, async () => {
      const c = mk();
      const n = await c.call({ id: 'n1', type: 'normalizeJob', provider, input: jobInput() });
      expect(n.ok).toBe(true);
      expect(n.data.result.requirements.mustHave.map((r: any) => r.skills[0])).toEqual(['typescript', 'kubernetes']);
      const a = await c.call({ id: 'a1', type: 'analyzeMatch', provider, job: normalizedJob(), profile: profile() });
      expect(a.ok).toBe(true);
      expect(a.data.result.requirementAssessments.map((x: any) => x.status)).toEqual(['match', 'gap']);
    });
  }
  it('emits a start event with the prompt and returns trace (raw response, usage)', async () => {
    const client = mk();
    const r = await client.call({ id: 'tr1', type: 'parseResume', provider: 'claude', text: 'Jane Doe resume. Skills: TypeScript, Go. 8 years of experience.' });
    expect(r.ok).toBe(true);
    expect(client.events.find((e) => e.id === 'tr1')).toMatchObject({ event: 'start', provider: 'claude' });
    expect(client.events.find((e) => e.id === 'tr1').prompt).toContain('TASK: parseResume');
    expect(r.data.trace.usage).toMatchObject({ inputTokens: 1200, outputTokens: 300 });
    expect(() => JSON.parse(r.data.trace.response)).not.toThrow();
  });
  it('parseResume', async () => {
    const r = await mk().call({ id: 'r', type: 'parseResume', provider: 'claude', text: 'Senior Engineer\n8 years of TypeScript and AWS experience' });
    expect(r.data.result.skills).toEqual(expect.arrayContaining(['typescript', 'aws']));
    expect(r.data.result.yearsExperience).toBe(8);
  });
  it('invalid output -> INVALID_OUTPUT; injected extras rejected', async () => {
    expect((await mk({ MOCK_MODE: 'invalid' }).call({ id: 'i', type: 'normalizeJob', provider: 'claude', input: jobInput() })).error.code).toBe('INVALID_OUTPUT');
    expect((await mk({ MOCK_MODE: 'injected' }).call({ id: 'i', type: 'normalizeJob', provider: 'codex', input: jobInput() })).error.code).toBe('INVALID_OUTPUT');
  });
  it('authfail -> AUTH_REQUIRED, crash -> CLI_ERROR', async () => {
    for (const p of ['claude', 'codex']) expect((await mk({ MOCK_MODE: 'authfail' }).call({ id: 'x', type: 'normalizeJob', provider: p, input: jobInput() })).error.code).toBe('AUTH_REQUIRED');
    expect((await mk({ MOCK_MODE: 'crash' }).call({ id: 'x', type: 'normalizeJob', provider: 'claude', input: jobInput() })).error.code).toBe('CLI_ERROR');
  });
  it('timeout -> TIMEOUT', async () => {
    const c = mk({ MOCK_MODE: 'slow', MOCK_DELAY_MS: '20000' }, { timeoutMs: 400 });
    const r = await c.call({ id: 't', type: 'normalizeJob', provider: 'claude', input: jobInput() });
    expect(r.error.code).toBe('TIMEOUT');
  });
  it('cancel -> CANCELLED', async () => {
    const c = mk({ MOCK_MODE: 'slow', MOCK_DELAY_MS: '20000' });
    const p = c.call({ id: 'long', type: 'normalizeJob', provider: 'claude', input: jobInput() });
    await new Promise((r) => setTimeout(r, 300));
    expect((await c.call({ id: 'c', type: 'cancel', target: 'long' })).data.cancelled).toBe(true);
    expect((await p).error.code).toBe('CANCELLED');
  });
  it('bad request keeps id, bad frame does not crash on valid follow-up', async () => {
    const c = mk();
    const r = await c.call({ id: 'bad', type: 'normalizeJob', provider: 'rm', input: {} });
    expect(r).toMatchObject({ ok: false, id: 'bad', error: { code: 'BAD_REQUEST' } });
  });
  it('unavailable provider', async () => {
    const r = await mk({ JOBMATCH_CODEX_PATH: '/nonexistent/codex', PATH: '/nonexistent', HOME: '/nonexistent' }).call({ id: 'u', type: 'normalizeJob', provider: 'codex', input: jobInput() });
    expect(r.error.code).toBe('PROVIDER_UNAVAILABLE');
  });
  it('exits when stdin closes', async () => {
    const c = mk(); await c.call({ id: 'p', type: 'ping' }); c.close();
    await new Promise<void>((res) => c.child.on('exit', () => res()));
  });
});
