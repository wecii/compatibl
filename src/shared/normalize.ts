import { JOB_SCHEMA_VERSION } from './constants';
import { contentHashOf } from './hash';
import type { JobExtractionInput, JobNormalizationAI, NormalizedJob } from './schemas';

/** Does this extraction contain enough content to be analyzed (vs. a listing card only)? */
export function hasEnoughContent(input: JobExtractionInput): boolean {
  return input.description.trim().length >= 200;
}

/**
 * Merge deterministic (structured/DOM) data with the AI normalization.
 * Structured values win for the fields they provide; `fieldOrigin` records provenance.
 */
export async function buildNormalizedJob(
  key: string,
  input: JobExtractionInput,
  ai: JobNormalizationAI,
  now = new Date(),
): Promise<NormalizedJob> {
  const origin: Record<string, 'structured' | 'ai'> = {};
  const pick = <T,>(name: string, structured: T | null | undefined, fromAi: T, isEmpty: (v: T) => boolean = (v) => v == null): T => {
    if (structured != null && !isEmpty(structured as T)) { origin[name] = 'structured'; return structured as T; }
    origin[name] = 'ai';
    return fromAi;
  };
  const known = (v: string | null | undefined) => (v ?? '').trim().length > 0;
  const metadata = {
    title: pick('title', input.title?.trim() || null, ai.metadata.title) as string,
    company: pick('company', input.company?.trim() || null, ai.metadata.company),
    descriptionLanguage: ai.metadata.descriptionLanguage,
    seniority: pick('seniority', input.seniority, ai.metadata.seniority),
    employmentType: pick('employmentType', input.employmentType, ai.metadata.employmentType),
  };
  const wm = input.workModel && input.workModel !== 'unknown' ? input.workModel : null;
  const location = {
    ...ai.location,
    workModel: pick('workModel', wm, ai.location.workModel),
  };
  const c = input.compensation;
  const compensation = c && (c.minimum != null || c.maximum != null) ? ((origin.compensation = 'structured'), c) : ((origin.compensation = 'ai'), ai.compensation);
  void known;
  return {
    schemaVersion: JOB_SCHEMA_VERSION,
    id: key,
    source: {
      platform: input.platform,
      url: input.url,
      extractedAt: now.toISOString(),
      contentHash: await contentHashOf({ title: input.title, company: input.company, description: input.description }),
      applyUrl: input.applyUrl,
    },
    metadata,
    location,
    requirements: ai.requirements,
    responsibilities: ai.responsibilities,
    compensation,
    confidence: ai.confidence,
    fieldOrigin: origin,
    rawDescription: input.description,
  };
}

export async function inputContentHash(input: JobExtractionInput): Promise<string> {
  return contentHashOf({ title: input.title, company: input.company, description: input.description });
}
