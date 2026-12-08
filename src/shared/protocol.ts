import { z } from 'zod';
import { PROTOCOL_VERSION, PROVIDER_IDS } from './constants';
import { AnswerEntrySchema, ApplicantSchema, FormAnswersAISchema, FormQuestionSchema } from './forms';
import { ApplicationDocsSchema, JobExtractionInputSchema, JobNormalizationAISchema, MatchAnalysisSchema, NormalizedJobSchema, InterviewPrepAISchema, InterviewGuideAISchema, RecruiterMessageAISchema, ResumeParseAISchema, TailorContextSchema, TailoredCoverLetterAISchema, TailoredCvAISchema, UserProfileSchema } from './schemas';

export const ProviderIdSchema = z.enum(PROVIDER_IDS);

/** Native Messaging protocol (extension <-> host). One JSON object per message. */
const base = { v: z.literal(PROTOCOL_VERSION), id: z.string().min(1).max(100) };
const providerOpts = { provider: ProviderIdSchema, model: z.string().max(80).nullable().optional() };

export const RequestSchema = z.discriminatedUnion('type', [
  z.object({ ...base, type: z.literal('ping') }),
  z.object({ ...base, type: z.literal('discover') }),
  z.object({ ...base, type: z.literal('cancel'), target: z.string() }),
  z.object({ ...base, type: z.literal('normalizeJob'), ...providerOpts, input: JobExtractionInputSchema }),
  z.object({ ...base, type: z.literal('analyzeMatch'), ...providerOpts, job: NormalizedJobSchema, profile: UserProfileSchema, cvText: z.string().max(60000).optional(), notes: z.string().max(20000).optional() }),
  z.object({ ...base, type: z.literal('parseResume'), ...providerOpts, text: z.string().min(20).max(60000) }),
  z.object({ ...base, type: z.literal('tailorCv'), ...providerOpts, job: NormalizedJobSchema, profile: UserProfileSchema, context: TailorContextSchema, docs: ApplicationDocsSchema }),
  z.object({
    ...base, type: z.literal('answerQuestions'), ...providerOpts,
    questions: z.array(FormQuestionSchema).min(1).max(30),
    bank: z.array(AnswerEntrySchema).max(200),
    /** The analyzed job when the application page could be resolved to one; otherwise null and only the hint is known. */
    job: NormalizedJobSchema.nullable(),
    hint: z.object({ title: z.string().max(300).nullable(), company: z.string().max(200).nullable() }),
    strengths: z.array(z.string().max(400)).max(20),
    docs: ApplicationDocsSchema,
    applicant: ApplicantSchema,
  }),
  z.object({ ...base, type: z.literal('tailorCoverLetter'), ...providerOpts, job: NormalizedJobSchema, profile: UserProfileSchema, context: TailorContextSchema, docs: ApplicationDocsSchema }),
  z.object({ ...base, type: z.literal('interviewPrep'), ...providerOpts, job: NormalizedJobSchema, profile: UserProfileSchema, context: TailorContextSchema, docs: ApplicationDocsSchema }),
  z.object({ ...base, type: z.literal('interviewGuide'), ...providerOpts, job: NormalizedJobSchema, profile: UserProfileSchema, context: TailorContextSchema, docs: ApplicationDocsSchema, stage: z.string().max(40), interviewer: z.string().max(100).optional() }),
  z.object({ ...base, type: z.literal('recruiterMessage'), ...providerOpts, note: z.string().max(1500).optional(), job: NormalizedJobSchema, profile: UserProfileSchema, context: TailorContextSchema, docs: ApplicationDocsSchema }),
]);
export type Request = z.infer<typeof RequestSchema>;

export type ErrorCode =
  | 'BAD_REQUEST' | 'PROVIDER_UNAVAILABLE' | 'AUTH_REQUIRED' | 'TIMEOUT' | 'CANCELLED'
  | 'INVALID_OUTPUT' | 'CLI_ERROR' | 'QUEUE_FULL' | 'INTERNAL' | 'HOST_UNAVAILABLE';

export interface ProviderInfo { id: string; available: boolean; path: string | null; version: string | null; detail: string | null }
export interface Usage { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheCreationTokens: number; costUsd: number | null }
/** Exact exchange with the AI CLI for one request (prompt in, raw structured output back). */
export interface Trace { provider: string; model: string | null; prompt: string; response: string | null; usage: Usage | null; durationMs: number }
/** Sent by the host while a request is still running (before the final Response). */
export interface HostEvent { v: 1; id: string; event: 'start'; provider: string; model: string | null; prompt: string }
export type ResponseData =
  | { type: 'pong'; hostVersion: string; node: string }
  | { type: 'discover'; providers: ProviderInfo[] }
  | { type: 'normalizeJob'; result: z.infer<typeof JobNormalizationAISchema>; provider: string; trace?: Trace }
  | { type: 'analyzeMatch'; result: z.infer<typeof MatchAnalysisSchema>; provider: string; trace?: Trace }
  | { type: 'parseResume'; result: z.infer<typeof ResumeParseAISchema>; provider: string; trace?: Trace }
  | { type: 'tailorCv'; result: z.infer<typeof TailoredCvAISchema>; provider: string; trace?: Trace; saved: SavedFiles }
  | { type: 'tailorCoverLetter'; result: z.infer<typeof TailoredCoverLetterAISchema>; provider: string; trace?: Trace; saved: SavedFiles }
  | { type: 'interviewPrep'; result: z.infer<typeof InterviewPrepAISchema>; provider: string; trace?: Trace }
  | { type: 'interviewGuide'; result: z.infer<typeof InterviewGuideAISchema>; provider: string; trace?: Trace; saved: SavedFiles }
  | { type: 'recruiterMessage'; result: z.infer<typeof RecruiterMessageAISchema>; provider: string; trace?: Trace }
  | { type: 'answerQuestions'; result: z.infer<typeof FormAnswersAISchema>; provider: string; trace?: Trace }
  | { type: 'cancel'; cancelled: boolean };

/** Where the host wrote a generated document (absolute paths on the user's machine). */
export interface SavedFiles { dir: string; files: string[]; /** page count of the generated PDF (null when no PDF was produced) */ pages: number | null; pdfError: string | null }

export type Response =
  | { v: 1; id: string; ok: true; data: ResponseData }
  | { v: 1; id: string; ok: false; error: { code: ErrorCode; message: string } };

/** Native messaging hard limits: host->browser 1 MB; browser->host 64 MiB. */
export const MAX_HOST_TO_BROWSER_BYTES = 1024 * 1024;
