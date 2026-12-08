import { z } from 'zod';
import { JOB_SCHEMA_VERSION } from './constants';

/**
 * NOTE: schemas that are sent to an AI CLI as JSON Schema ("*AI" schemas) avoid `.optional()`
 * and use `.nullable()` instead, so they are valid for strict structured-output modes.
 */
export const WorkModel = z.enum(['remote', 'hybrid', 'onsite', 'unknown']);
export type WorkModel = z.infer<typeof WorkModel>;

export const RequirementSchema = z.object({
  text: z.string().max(400),
  /** Canonical skill/technology names mentioned by this requirement (may be empty). */
  skills: z.array(z.string().max(80)).max(12),
  kind: z.enum(['skill', 'experience', 'education', 'certification', 'other']),
  /** true = stated in the posting; false = inferred by the model. */
  explicit: z.boolean(),
  /** Verbatim quote from the posting supporting this requirement. */
  evidence: z.string().max(400).nullable(),
});
export type Requirement = z.infer<typeof RequirementSchema>;

export const LanguageRequirementSchema = z.object({
  language: z.string().max(60),
  level: z.string().max(40).nullable(), // CEFR (A1..C2) / "fluent" / "native" ...
  required: z.boolean(),
  explicit: z.boolean(),
  evidence: z.string().max(400).nullable(),
});
export type LanguageRequirement = z.infer<typeof LanguageRequirementSchema>;

export const ExperienceRequirementSchema = z.object({
  area: z.string().max(120), // e.g. "software engineering", "Kubernetes"; "general" for total
  minYears: z.number().min(0).max(60).nullable(),
  maxYears: z.number().min(0).max(60).nullable(),
  explicit: z.boolean(),
  evidence: z.string().max(400).nullable(),
});
export type ExperienceRequirement = z.infer<typeof ExperienceRequirementSchema>;

const MetadataAI = z.object({
  title: z.string().max(300),
  company: z.string().max(200).nullable(),
  descriptionLanguage: z.string().max(40).nullable(),
  seniority: z.string().max(60).nullable(),
  employmentType: z.string().max(60).nullable(),
});
const LocationAI = z.object({
  country: z.string().max(80).nullable(),
  city: z.string().max(120).nullable(),
  workModel: WorkModel,
  remoteRestrictions: z.array(z.string().max(120)).max(10),
});
const CompensationAI = z.object({
  minimum: z.number().nonnegative().nullable(),
  maximum: z.number().nonnegative().nullable(),
  currency: z.string().max(10).nullable(),
  period: z.string().max(20).nullable(),
});

/** What the AI CLI returns when normalizing a job (strict-mode friendly). */
export const JobNormalizationAISchema = z.object({
  metadata: MetadataAI,
  location: LocationAI,
  requirements: z.object({
    mustHave: z.array(RequirementSchema).max(40),
    niceToHave: z.array(RequirementSchema).max(40),
    languages: z.array(LanguageRequirementSchema).max(10),
    experience: z.array(ExperienceRequirementSchema).max(15),
  }),
  responsibilities: z.array(z.string().max(400)).max(40),
  compensation: CompensationAI,
  /** 0..1 self-assessed extraction confidence. */
  confidence: z.number().min(0).max(1),
});
export type JobNormalizationAI = z.infer<typeof JobNormalizationAISchema>;

export const NormalizedJobSchema = JobNormalizationAISchema.extend({
  schemaVersion: z.literal(JOB_SCHEMA_VERSION),
  id: z.string(),
  source: z.object({
    platform: z.string(),
    url: z.string(),
    extractedAt: z.string(),
    contentHash: z.string(),
    /** Application URL when the page exposes one; otherwise the job page URL is used. */
    applyUrl: z.string().nullable().default(null),
  }),
  /** Which fields came from deterministic structured data (JSON-LD/DOM) vs. AI. */
  fieldOrigin: z.record(z.string(), z.enum(['structured', 'ai'])),
  rawDescription: z.string(),
});
export type NormalizedJob = z.infer<typeof NormalizedJobSchema>;

/** Input assembled by a site adapter (deterministic extraction). */
export const JobExtractionInputSchema = z.object({
  platform: z.string(),
  url: z.string(),
  jobKey: z.string().nullable(),
  title: z.string().nullable(),
  company: z.string().nullable(),
  location: z.string().nullable(),
  workModel: WorkModel.nullable(),
  employmentType: z.string().nullable(),
  seniority: z.string().nullable(),
  salaryText: z.string().nullable(),
  applyUrl: z.string().nullable(),
  /** Full description text (detail pages). Empty on listing cards. */
  description: z.string(),
  compensation: z
    .object({ minimum: z.number().nullable(), maximum: z.number().nullable(), currency: z.string().nullable(), period: z.string().nullable() })
    .nullable(),
});
export type JobExtractionInput = z.infer<typeof JobExtractionInputSchema>;

// ---------------- Profile ----------------
export const LanguageSkillSchema = z.object({ language: z.string(), level: z.string() }); // level: CEFR or fluent/native...
export const HardConstraintsSchema = z.object({
  allowedWorkModels: z.array(WorkModel).default([]), // empty = no constraint
  allowedCountries: z.array(z.string()).default([]),
  minSalary: z.number().nullable().default(null),
  salaryCurrency: z.string().nullable().default(null),
  excludedKeywords: z.array(z.string()).default([]),
  excludedCompanies: z.array(z.string()).default([]),
});
export const UserProfileSchema = z.object({
  currentRole: z.string().default(''),
  yearsExperience: z.number().nullable().default(null),
  seniority: z.string().default(''),
  skills: z.array(z.string()).default([]),
  frameworks: z.array(z.string()).default([]),
  cloudPlatforms: z.array(z.string()).default([]),
  architectureExperience: z.array(z.string()).default([]),
  industries: z.array(z.string()).default([]),
  languages: z.array(LanguageSkillSchema).default([]),
  preferredRoles: z.array(z.string()).default([]),
  preferredLocations: z.array(z.string()).default([]),
  preferredWorkModels: z.array(WorkModel).default([]),
  salaryExpectation: z.object({ amount: z.number().nullable().default(null), currency: z.string().nullable().default(null), period: z.string().nullable().default(null) }).default({ amount: null, currency: null, period: null }),
  hardConstraints: HardConstraintsSchema.default(() => HardConstraintsSchema.parse({})),
  /** Short professional summary / responsibilities done, used for role alignment. */
  summary: z.string().default(''),
  /** Per-skill years, when known. */
  skillYears: z.record(z.string(), z.number()).default({}),
});
export type UserProfile = z.infer<typeof UserProfileSchema>;

/** AI output when parsing resume text into a profile (strict-mode friendly). */
export const ResumeParseAISchema = z.object({
  currentRole: z.string(),
  yearsExperience: z.number().nullable(),
  seniority: z.string(),
  skills: z.array(z.string()).max(80),
  frameworks: z.array(z.string()).max(60),
  cloudPlatforms: z.array(z.string()).max(30),
  architectureExperience: z.array(z.string()).max(30),
  industries: z.array(z.string()).max(30),
  languages: z.array(LanguageSkillSchema).max(15),
  preferredRoles: z.array(z.string()).max(15),
  summary: z.string().max(1500),
  skillYears: z.array(z.object({ skill: z.string(), years: z.number() })).max(60),
});
export type ResumeParseAI = z.infer<typeof ResumeParseAISchema>;

// ---------------- Match ----------------
export const AssessmentStatus = z.enum(['match', 'partial', 'gap', 'unknown']);
export type AssessmentStatus = z.infer<typeof AssessmentStatus>;

/** AI-assisted interpretation: judgments + evidence only. Never the final score. */
export const MatchAnalysisSchema = z.object({
  requirementAssessments: z
    .array(z.object({
      requirement: z.string().max(400), // must echo a requirement text from the job
      status: AssessmentStatus,
      evidence: z.string().max(400), // profile evidence or "" when unknown
    }))
    .max(100),
  /** 0..1 alignment of job responsibilities with the profile's roles; null when not assessable. */
  responsibilityAlignment: z.object({ score: z.number().min(0).max(1).nullable(), rationale: z.string().max(600) }),
  strengths: z.array(z.string().max(300)).max(10),
  concerns: z.array(z.string().max(300)).max(10),
  confidence: z.number().min(0).max(1),
});
export type MatchAnalysis = z.infer<typeof MatchAnalysisSchema>;

export const CATEGORIES = ['technical', 'experience', 'responsibilities', 'location', 'language'] as const;
export type Category = (typeof CATEGORIES)[number];
export type Weights = Record<Category, number>;

export const ReqOutcome = z.object({
  text: z.string(),
  status: z.enum(['match', 'partial', 'gap', 'insufficient']),
  source: z.enum(['deterministic', 'ai']),
  evidence: z.string().nullable(),
  importance: z.enum(['must', 'nice']),
});
export type ReqOutcome = z.infer<typeof ReqOutcome>;

export const JobMatchResultSchema = z.object({
  schemaVersion: z.number(),
  jobId: z.string(),
  profileVersion: z.string(),
  configVersion: z.number(),
  /** null when there is no usable evidence at all (never fabricated). */
  overallScore: z.number().min(0).max(100).nullable(),
  /** Score before hard-constraint cap. */
  rawScore: z.number().min(0).max(100).nullable(),
  capped: z.boolean(),
  confidence: z.number().min(0).max(1),
  label: z.enum(['strong', 'good', 'partial', 'weak', 'blocked', 'incompatible', 'insufficient']),
  categories: z.object({
    technical: z.number().nullable(), experience: z.number().nullable(), responsibilities: z.number().nullable(),
    location: z.number().nullable(), language: z.number().nullable(),
  }),
  weightsUsed: z.record(z.string(), z.number()),
  matchedRequirements: z.array(z.string()),
  missingRequirements: z.array(z.string()),
  partialMatches: z.array(z.string()),
  insufficientInfo: z.array(z.string()),
  /** Soft skills / attitudes the posting asks for: never scored or reported as gaps, but worth weaving into the CV. */
  improvements: z.array(z.string()).default([]),
  hardConstraintViolations: z.array(z.string()),
  strengths: z.array(z.string()),
  concerns: z.array(z.string()),
  explanation: z.string(),
  outcomes: z.array(ReqOutcome),
  analyzedAt: z.string(),
});
export type JobMatchResult = z.infer<typeof JobMatchResultSchema>;

// ---------------- Tailored documents (CV / cover letter per job) ----------------
/** The user's fixed source documents + rules. Stored locally; sent to the AI CLI only when tailoring. */
export const ApplicationDocsSchema = z.object({
  /** Base CV as plain text/markdown. The ONLY source of facts besides `candidateNotes`. */
  baseCv: z.string().max(40000).default(''),
  /** Fixed cover-letter template (structure + tone are kept; content is tailored). */
  coverLetterTemplate: z.string().max(20000).default(''),
  /** Extra facts the CV does not state (e.g. "Go: used in production at X for 2 years"). Treated as true. */
  candidateNotes: z.string().max(10000).default(''),
  /** Extra user rules appended to the built-in rules (e.g. "never mention my current employer in the letter"). */
  extraRules: z.string().max(5000).default(''),
});
export type ApplicationDocs = z.infer<typeof ApplicationDocsSchema>;
export const emptyDocs = (): ApplicationDocs => ApplicationDocsSchema.parse({});

/** What the scoring already established about this job; steers what to emphasize / which gaps to leave alone. */
export const TailorContextSchema = z.object({
  /** Skill-level matches: the CV may still lack the requirement's own wording/context (e.g. "Go" listed vs. "Go in production" asked). */
  matched: z.array(z.object({ requirement: z.string().max(400), evidence: z.string().max(400) })).max(60),
  partial: z.array(z.object({ requirement: z.string().max(400), evidence: z.string().max(400) })).max(60),
  gaps: z.array(z.string().max(400)).max(60),
  unknown: z.array(z.string().max(400)).max(60),
  /** Soft skills the posting asks for: to be written into the CV (summary, bullets) in the job's wording. */
  improvements: z.array(z.string().max(400)).max(60).default([]),
  strengths: z.array(z.string().max(400)).max(20),
});
export type TailorContext = z.infer<typeof TailorContextSchema>;

export const CvChangeSchema = z.object({
  kind: z.enum(['reworded', 'keyword-aligned', 'soft-skill-added', 'reordered', 'emphasized']),
  before: z.string().max(600).nullable(),
  after: z.string().max(600),
  /** The job requirement this change targets, if any. */
  requirement: z.string().max(400).nullable(),
  /** true = relies on an inference beyond the literal CV text; the user should verify it. */
  needsReview: z.boolean(),
});
export type CvChange = z.infer<typeof CvChangeSchema>;

export const TailoredCvAISchema = z.object({
  /** The complete tailored CV in markdown. */
  cvMarkdown: z.string().max(30000),
  changes: z.array(CvChangeSchema).max(60),
  /** Job requirements deliberately NOT claimed because neither the CV nor the notes support them. */
  notClaimed: z.array(z.string().max(400)).max(40),
});
export type TailoredCvAI = z.infer<typeof TailoredCvAISchema>;

export const TailoredCoverLetterAISchema = z.object({
  /** The complete letter in markdown/plain text, ready to send. */
  letter: z.string().max(12000),
  /** The points chosen to be emphasized, each with where in the CV/notes it comes from. */
  highlights: z.array(z.object({ point: z.string().max(400), source: z.string().max(400), requirement: z.string().max(400).nullable() })).max(12),
  notClaimed: z.array(z.string().max(400)).max(40),
});
export type TailoredCoverLetterAI = z.infer<typeof TailoredCoverLetterAISchema>;

/** Short outreach note to the recruiter / hiring contact after applying. Only shown to the user, never sent. */
export const RecruiterMessageAISchema = z.object({ message: z.string().max(3000) });
export type RecruiterMessageAI = z.infer<typeof RecruiterMessageAISchema>;

/** Interview preparation for an applied job: what to watch for, how to prepare, keywords to be fluent in. Shown to the user and saved locally. */
export const InterviewPrepAISchema = z.object({
  attentionPoints: z.array(z.string().max(500)).max(12),
  preparationTips: z.array(z.string().max(500)).max(12),
  keywords: z.array(z.string().max(80)).max(30),
});
export type InterviewPrep = z.infer<typeof InterviewPrepAISchema>;

/** Full, job-specific interview preparation guide (rendered to a PDF by the host). Explanations are Turkish; questions/answers are English. */
const S = (n: number) => z.string().max(n);
export const InterviewGuideAISchema = z.object({
  company: S(120),
  briefing: z.object({
    companyOverview: S(900), productsServices: S(900), businessModel: S(700), teamDomain: S(700), roleOverview: S(900),
    technologyStack: S(700), recentDevelopments: S(900), compensation: S(500),
    /** which statements come from the posting vs. general knowledge that should be verified */
    verifyNote: S(600),
  }),
  strategy: z.object({
    interviewType: S(400), interviewerProfile: S(600), roleAlignment: S(900), mainMessage: S(600),
    keyStrengths: z.array(S(400)).max(8), competitiveAdvantages: z.array(S(400)).max(6), potentialGaps: z.array(S(500)).max(6), keyExperiences: z.array(S(500)).max(8),
  }),
  questions: z.array(z.object({ question: S(300), answer: S(1800), hint: z.array(S(500)).min(1).max(6) })).min(1).max(10),
  behavioral: z.object({ estimated: z.boolean(), traits: z.array(z.object({ trait: S(80), message: S(400) })).min(3).max(10) }),
  questionsToAsk: z.array(z.object({ question: S(300), top: z.boolean() })).min(1).max(5),
  plan: z.array(z.object({ minutes: z.number().int().min(1).max(60), focus: S(120), detail: S(500) })).min(3).max(8),
  recommendations: z.array(S(500)).min(3).max(5),
  /** pages actually consulted during research (http/https URLs) */
  sources: z.array(S(300)).max(10),
});
export type InterviewGuideAI = z.infer<typeof InterviewGuideAISchema>;
