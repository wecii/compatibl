import type { ProviderInfo, Usage } from '../../shared/protocol';

export type Task = 'normalizeJob' | 'analyzeMatch' | 'parseResume' | 'tailorCv' | 'tailorCoverLetter' | 'answerQuestions' | 'recruiterMessage' | 'interviewPrep' | 'interviewGuide';

export interface RunOptions { /** allow web search/fetch (company research) */ research?: boolean; model?: string | null; /** called with token usage when the CLI reports it */ onUsage?: (u: Usage) => void }

/** Low-level provider: runs one prompt with a JSON schema, returns parsed (unvalidated) JSON. */
export interface AIProvider {
  id: 'claude' | 'codex';
  discover(): Promise<ProviderInfo>;
  isAvailable(): Promise<boolean>;
  run(task: Task, prompt: string, jsonSchema: Record<string, unknown>, signal: AbortSignal, opts?: RunOptions): Promise<unknown>;
}
