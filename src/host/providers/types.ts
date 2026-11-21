import type { ProviderInfo } from '../../shared/protocol';

export type Task = 'normalizeJob' | 'analyzeMatch' | 'parseResume';

export interface RunOptions { model?: string | null }

/** Low-level provider: runs one prompt with a JSON schema, returns parsed (unvalidated) JSON. */
export interface AIProvider {
  id: 'claude' | 'codex';
  discover(): Promise<ProviderInfo>;
  isAvailable(): Promise<boolean>;
  run(task: Task, prompt: string, jsonSchema: Record<string, unknown>, signal: AbortSignal, opts?: RunOptions): Promise<unknown>;
}
