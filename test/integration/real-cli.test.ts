import { describe, expect, it } from 'vitest';
import { createProviders, discoverAll, runTask } from '../../src/host/providers';

const on = process.env.JOBMATCH_INTEGRATION === '1';
const text = 'Jane Doe\nSenior Software Engineer\n8 years of experience building TypeScript and Node.js services on AWS. Speaks English (fluent) and German (B2).';

describe.skipIf(!on)('real CLIs (opt-in, may incur cost)', () => {
  const providers = createProviders(process.env, {});
  for (const id of ['claude', 'codex'] as const) {
    it(`${id}: parseResume`, async (ctx) => {
      const info = (await discoverAll(providers)).find((p) => p.id === id)!;
      if (!info.available) return ctx.skip();
      const model = id === 'claude' ? 'haiku' : null;
      const r: any = await runTask(providers[id], { v: 1, id: 'i', type: 'parseResume', provider: id, model, text } as any, AbortSignal.timeout(120000));
      expect(r.skills.map((s: string) => s.toLowerCase())).toContain('typescript');
    }, 150000);
  }
});
