import type { z } from 'zod';
import type { ProviderInfo, Request } from '../../shared/protocol';
import { JobNormalizationAISchema, MatchAnalysisSchema, ResumeParseAISchema } from '../../shared/schemas';
import { HostError } from '../common';
import type { HostConfig } from '../config';
import { analyzeMatchPrompt, normalizeJobPrompt, parseResumePrompt } from '../prompts';
import { ClaudeProvider } from './claude';
import { CodexProvider } from './codex';
import { strictParse, toJsonSchema } from './schema';
import type { AIProvider, Task } from './types';

export function createProviders(env: NodeJS.ProcessEnv, cfg: HostConfig): Record<'claude' | 'codex', AIProvider> {
  return { claude: new ClaudeProvider(env, cfg), codex: new CodexProvider(env, cfg) };
}

export async function discoverAll(p: Record<string, AIProvider>): Promise<ProviderInfo[]> {
  return Promise.all(Object.values(p).map((x) => x.discover()));
}

const SCHEMAS: Record<Task, z.ZodType> = {
  normalizeJob: JobNormalizationAISchema, analyzeMatch: MatchAnalysisSchema, parseResume: ResumeParseAISchema,
};

type AiRequest = Extract<Request, { type: Task }>;

/** Run an AI task and return strictly validated output (never pass-through). */
export async function runTask(provider: AIProvider, req: AiRequest, signal: AbortSignal): Promise<unknown> {
  const prompt = req.type === 'normalizeJob' ? normalizeJobPrompt(req.input)
    : req.type === 'analyzeMatch' ? analyzeMatchPrompt(req.job, req.profile) : parseResumePrompt(req.text);
  const schema = SCHEMAS[req.type];
  const raw = await provider.run(req.type, prompt, toJsonSchema(schema), signal, { model: req.model });
  const v = strictParse(schema, raw);
  if (!v.ok) throw new HostError('INVALID_OUTPUT', `provider output failed validation: ${v.message}`);
  return v.data;
}
