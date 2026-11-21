import { z } from 'zod';

// ---------------- Stored data (chrome.storage.local, key "form") ----------------
export const ApplicantSchema = z.object({
  fullName: z.string().max(120).default(''),
  firstName: z.string().max(80).default(''),
  lastName: z.string().max(80).default(''),
  email: z.string().max(160).default(''),
  phone: z.string().max(40).default(''),
  location: z.string().max(160).default(''),
  linkedin: z.string().max(200).default(''),
  github: z.string().max(200).default(''),
  website: z.string().max(200).default(''),
  /** Free text, e.g. "In the process of obtaining the German Opportunity Card; eligible for EU Blue Card". */
  workAuthorization: z.string().max(500).default(''),
  noticePeriod: z.string().max(200).default(''),
  salaryExpectation: z.string().max(200).default(''),
});
export type Applicant = z.infer<typeof ApplicantSchema>;

export const AnswerEntrySchema = z.object({
  id: z.string().min(1).max(60),
  /** Canonical question this answer is for. Alternative phrasings are recognised semantically by the AI. */
  question: z.string().min(1).max(500),
  /** May contain {{company}} and {{role}} placeholders, filled from the job when known. */
  answer: z.string().min(1).max(5000),
  source: z.enum(['user', 'ai']).default('user'),
});
export type AnswerEntry = z.infer<typeof AnswerEntrySchema>;

export const FormDataSchema = z.object({
  applicant: ApplicantSchema.default(() => ApplicantSchema.parse({})),
  answers: z.array(AnswerEntrySchema).max(200).default([]),
});
export type FormData = z.infer<typeof FormDataSchema>;
export const emptyFormData = (): FormData => FormDataSchema.parse({});

// ---------------- Questions answered by the AI (host task) ----------------
export const FormQuestionSchema = z.object({
  id: z.string().min(1).max(40),
  text: z.string().min(1).max(1500),
  /** maxlength attribute of the field, when it has one. */
  maxLength: z.number().int().min(1).max(20000).nullable(),
  /** The candidate's own short hint for THIS field (e.g. "use my Metavest experience"): guidance on what to draw on, never quoted in the answer. */
  instruction: z.string().max(600).nullable().default(null),
});
export type FormQuestion = z.infer<typeof FormQuestionSchema>;

/** Strict-mode friendly (no optionals). */
export const FormAnswersAISchema = z.object({
  answers: z.array(z.object({
    id: z.string().max(40),
    /** id of the matching answer-bank entry, or null when the answer was written fresh. */
    bankId: z.string().max(60).nullable(),
    /** Fresh answer text; must be "" when bankId is set (bank answers are inserted verbatim by the extension). */
    answer: z.string().max(5000),
    /** true when the answer relies on an inference or the question could not be answered from the sources. */
    needsReview: z.boolean(),
    /** true = do not fill (not answerable from the sources without inventing facts). */
    skip: z.boolean(),
  })).max(40),
});
export type FormAnswersAI = z.infer<typeof FormAnswersAISchema>;

export interface FilledAnswer { id: string; answer: string; source: 'bank' | 'ai'; bankId: string | null; needsReview: boolean }

// ---------------- Field classification (deterministic, EN / DE / TR) ----------------
/** Standard keys whose fields get the AI button too: they need judgment, not just the stored text. */
export const JUDGMENT_KEYS: StdKey[] = ['workAuthorization', 'noticePeriod', 'salaryExpectation'];
export type StdKey = 'fullName' | 'firstName' | 'lastName' | 'email' | 'phone' | 'location' | 'linkedin' | 'github' | 'website' | 'workAuthorization' | 'noticePeriod' | 'salaryExpectation';

/** Fields we never touch (demographic / sensitive / security). */
const SENSITIVE = /\b(?:gender|sex\b|race\b|racial|ethnic|veteran|disabilit|handicap|sexual orientation|pronoun|religio|geschlecht|ethnisch|behinderung|cinsiyet|ırk|engelli|date of birth|birth ?date|geburtsdatum|social security|passport|iban|password|passwort|şifre|captcha)/i;

const norm = (s: string) => s.toLowerCase().replace(/[*✱]|\(required\)|\(optional\)|\brequired\b|\boptional\b|\bpflichtfeld\b|\bzorunlu\b/g, ' ').replace(/\s+/g, ' ').trim();

export function isSensitiveLabel(label: string): boolean { return SENSITIVE.test(label); }

/** Map a field (label text + type/autocomplete/name hints) to a standard applicant key. Long free-text questions never map. */
export function classifyField(labelRaw: string, hints: { type?: string; autocomplete?: string; name?: string } = {}): StdKey | null {
  const label = norm(labelRaw);
  const ac = (hints.autocomplete ?? '').toLowerCase(); const nm = (hints.name ?? '').toLowerCase(); const type = (hints.type ?? '').toLowerCase();
  if (SENSITIVE.test(label) || SENSITIVE.test(nm)) return null;
  // autocomplete tokens are the most reliable signal
  if (/\bgiven-name\b/.test(ac)) return 'firstName'; if (/\bfamily-name\b/.test(ac)) return 'lastName'; if (ac === 'name') return 'fullName';
  if (/\bemail\b/.test(ac)) return 'email'; if (/\btel\b/.test(ac)) return 'phone';
  if (type === 'email') return 'email'; if (type === 'tel') return 'phone';
  if (label.length > 90) return null; // a long label is a question, not a standard field
  if (/linkedin/.test(label) || /linkedin/.test(nm)) return 'linkedin';
  if (/github/.test(label) || /github/.test(nm)) return 'github';
  if (/e-?mail|e-?post/.test(label)) return 'email';
  if (/\b(phone|mobile|cell|telefon|handy|rufnummer|gsm|telefonnummer)\b/.test(label)) return 'phone';
  if (/^(your |legal |full )*(full )?name$|^(vollständiger |ihr )?name$|^ad soyad|^adınız soyadınız|^full legal name/.test(label)) return 'fullName';
  if (/\b(first|given)\s*name\b|\bvorname\b|^(adınız|ad|isim)$/.test(label)) return 'firstName';
  if (/\b(last|family|sur)\s*name\b|\bnachname\b|\bfamilienname\b|\bsoyad/.test(label)) return 'lastName';
  if (/\b(website|portfolio|personal (site|url|page)|homepage|webseite|blog)\b/.test(label)) return 'website';
  if (/notice period|earliest (possible )?(start|date)|when can you start|start date|availability|kündigungsfrist|frühester|verfügbar|ne zaman başlayabilir/.test(label)) return 'noticePeriod';
  if (/salary|compensation expectation|expected (pay|compensation)|gehalt|vergütung|maaş/.test(label)) return 'salaryExpectation';
  if (/work (permit|authori[sz]ation)|authori[sz]ed to work|right to work|visa|sponsorship|arbeitserlaubnis|aufenthalt|çalışma izni/.test(label)) return 'workAuthorization';
  if (/^(current )?(city|location|town|residence|address)$|where are you (currently )?(based|located)|current location|wohnort|standort|\bort\b|şehir|konum/.test(label)) return 'location';
  return null;
}

/** Fill {{company}} / {{role}} in an answer-bank entry; unknown placeholders are left out rather than shown raw. */
export function fillPlaceholders(answer: string, ctx: { company: string | null; role: string | null }): string {
  return answer
    .replace(/\{\{\s*company\s*\}\}/gi, ctx.company ?? 'your company')
    .replace(/\{\{\s*(role|position|title)\s*\}\}/gi, ctx.role ?? 'this role');
}

/** Frequently asked open-ended application questions; used to draft an initial answer bank from the CV. */
export const COMMON_QUESTIONS: string[] = [
  'Why are you interested in working at {{company}} and in this {{role}} position? (write the answer with the literal placeholders {{company}} and {{role}} instead of real names)',
  'Can you share an example of a complex backend system you have built or significantly improved? What challenges did you face, and how did you solve them?',
  'Describe a time you made an important architectural or technical decision. What were the trade-offs and the outcome?',
  'Tell us about a production incident or reliability problem you handled and what you changed afterwards.',
  'What are you looking for in your next role?',
  'Tell us about a project you are particularly proud of and your contribution to it.',
  'How do you collaborate with product, design and other engineers? Give an example.',
  'Describe your experience with mentoring or leading other engineers.',
  'What is your experience with cloud infrastructure and running services in production?',
  'Is there anything else you would like us to know about you?',
];
