import type { z } from 'zod';
import type { ProviderInfo, Request, Trace, Usage } from '../../shared/protocol';
import { InterviewPrepAISchema, InterviewGuideAISchema, JobNormalizationAISchema, MatchAnalysisSchema, RecruiterMessageAISchema, ResumeParseAISchema, TailoredCoverLetterAISchema, TailoredCvAISchema } from '../../shared/schemas';
import { HostError } from '../common';
import type { HostConfig } from '../config';
import { answerQuestionsPrompt, analyzeMatchPrompt, interviewGuidePrompt, interviewPrepPrompt, normalizeJobPrompt, parseResumePrompt, recruiterMessagePrompt, tailorCoverLetterPrompt, tailorCvPrompt } from '../prompts';
import { ClaudeProvider } from './claude';
import { CodexProvider } from './codex';
import { FormAnswersAISchema } from '../../shared/forms';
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
  tailorCv: TailoredCvAISchema, tailorCoverLetter: TailoredCoverLetterAISchema,
  answerQuestions: FormAnswersAISchema, recruiterMessage: RecruiterMessageAISchema, interviewPrep: InterviewPrepAISchema, interviewGuide: InterviewGuideAISchema,
};

type AiRequest = Extract<Request, { type: Task }>;

const CAP = 200_000; // keep Native Messaging responses far below the 1 MB host→browser limit
const cap = (t: string) => (t.length > CAP ? `${t.slice(0, CAP)}\n…[truncated ${t.length - CAP} chars]` : t);

/** Run an AI task; returns strictly validated output plus the exact exchange (for the UI's "conversation" view). */
export async function runTaskTraced(provider: AIProvider, req: AiRequest, signal: AbortSignal, onStart?: (prompt: string) => void): Promise<{ data: unknown; trace: Trace }> {
  const prompt = req.type === 'normalizeJob' ? normalizeJobPrompt(req.input)
    : req.type === 'analyzeMatch' ? analyzeMatchPrompt(req.job, req.profile, { cvText: req.cvText, notes: req.notes })
    : req.type === 'tailorCv' ? tailorCvPrompt(req)
    : req.type === 'tailorCoverLetter' ? tailorCoverLetterPrompt(req)
    : req.type === 'interviewGuide' ? interviewGuidePrompt(req)
    : req.type === 'interviewPrep' ? interviewPrepPrompt(req)
    : req.type === 'recruiterMessage' ? recruiterMessagePrompt(req)
    : req.type === 'answerQuestions' ? answerQuestionsPrompt(req) : parseResumePrompt(req.text);
  const schema = SCHEMAS[req.type];
  onStart?.(cap(prompt));
  const t0 = Date.now(); let usage: Usage | null = null;
  const raw = await provider.run(req.type, prompt, toJsonSchema(schema), signal, { model: req.model, research: req.type === 'interviewGuide', onUsage: (u) => { usage = u; } });
  const v = strictParse(schema, raw);
  if (!v.ok) throw new HostError('INVALID_OUTPUT', `provider output failed validation: ${v.message}`);
  let response: string | null = null; try { response = cap(JSON.stringify(raw, null, 2)); } catch { /* ignore */ }
  return { data: v.data, trace: { provider: provider.id, model: req.model ?? null, prompt: cap(prompt), response, usage, durationMs: Date.now() - t0 } };
}

/** Run an AI task and return strictly validated output (never pass-through). */
export async function runTask(provider: AIProvider, req: AiRequest, signal: AbortSignal): Promise<unknown> {
  return (await runTaskTraced(provider, req, signal)).data;
}
