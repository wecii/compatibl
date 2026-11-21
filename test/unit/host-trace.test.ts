import { describe, expect, it } from 'vitest';
import { parseClaudeUsage } from '../../src/host/providers/claude';
import { runTaskTraced } from '../../src/host/providers';

describe('trace / usage', () => {
  it('parses claude usage + cost from the envelope', () => {
    const u = parseClaudeUsage(JSON.stringify({ total_cost_usd: 0.5, usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 3, cache_creation_input_tokens: 2 } }));
    expect(u).toEqual({ inputTokens: 10, outputTokens: 5, cacheReadTokens: 3, cacheCreationTokens: 2, costUsd: 0.5 });
    expect(parseClaudeUsage('not json')).toBeNull();
    expect(parseClaudeUsage('{}')).toBeNull();
  });
  it('runTaskTraced reports prompt at start, then raw response + usage', async () => {
    const out = { currentRole: 'x', yearsExperience: null, seniority: '', skills: [], frameworks: [], cloudPlatforms: [], architectureExperience: [], industries: [], languages: [], preferredRoles: [], summary: '', skillYears: [] };
    const provider: any = { id: 'claude', run: async (_t: string, _p: string, _s: unknown, _sig: AbortSignal, o: any) => { o.onUsage({ inputTokens: 7, outputTokens: 3, cacheReadTokens: 0, cacheCreationTokens: 0, costUsd: 0.01 }); return out; } };
    let started = '';
    const r = await runTaskTraced(provider, { v: 1, id: 'a', type: 'parseResume', provider: 'claude', text: 'Jane Doe resume text that is long enough' } as any, new AbortController().signal, (p) => { started = p; });
    expect(started).toContain('parseResume'); expect(started).toContain('Jane Doe');
    expect(r.trace.prompt).toBe(started);
    expect(JSON.parse(r.trace.response!)).toEqual(out);
    expect(r.trace.usage?.inputTokens).toBe(7);
  });
});
