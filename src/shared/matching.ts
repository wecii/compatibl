import { MATCH_CONFIG_VERSION, MATCH_SCHEMA_VERSION } from './constants';
import {
  CATEGORIES, type Category, type JobMatchResult, type MatchAnalysis, type NormalizedJob, type ReqOutcome, type UserProfile, type Weights,
} from './schemas';
import { DEFAULT_WEIGHTS } from './settings';

type Status = ReqOutcome['status'];
const STATUS_SCORE: Record<Status, number | null> = { match: 1, partial: 0.5, gap: 0, insufficient: null };

// ---------- skill normalisation ----------
const ALIASES: Record<string, string> = {
  js: 'javascript', ts: 'typescript', k8s: 'kubernetes', postgres: 'postgresql', psql: 'postgresql', node: 'node.js', nodejs: 'node.js',
  reactjs: 'react', 'react.js': 'react', vuejs: 'vue', 'vue.js': 'vue', golang: 'go', 'c sharp': 'c#', dotnet: '.net', 'dot net': '.net',
  'amazon web services': 'aws', gcp: 'google cloud', 'google cloud platform': 'google cloud', ml: 'machine learning', gh: 'github',
  tf: 'terraform', 'ci/cd': 'ci/cd', cicd: 'ci/cd', mongo: 'mongodb', expressjs: 'express', nextjs: 'next.js', py: 'python',
};
export function normSkill(s: string): string {
  const t = s.toLowerCase().replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^[^\w#+.]+|[^\w#+]+$/g, '');
  return ALIASES[t] ?? t;
}
export function profileSkillSet(p: UserProfile): Set<string> {
  return new Set([...p.skills, ...p.frameworks, ...p.cloudPlatforms, ...p.architectureExperience].map(normSkill).filter(Boolean));
}
const containsWord = (hay: string, needle: string) =>
  needle.length > 0 && new RegExp(`(^|[^\\w#+.])${needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\w#+.])`, 'i').test(hay);

// ---------- helpers ----------
const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
const round = (n: number, d = 0) => { const m = 10 ** d; return Math.round(n * m) / m; };
function wavg(items: { s: number | null; w: number }[]): number | null {
  const known = items.filter((i) => i.s != null);
  const tw = known.reduce((a, i) => a + i.w, 0);
  return tw > 0 ? known.reduce((a, i) => a + (i.s as number) * i.w, 0) / tw : null;
}
const SENIORITY: [RegExp, number][] = [
  [/intern|trainee/, 0], [/junior|entry|graduate|\bjr\b/, 1], [/mid|intermediate|associate/, 2], [/senior|\bsr\b/, 3],
  [/staff|lead|principal|architect|head|director|manager/, 4],
];
export function seniorityLevel(s: string | null | undefined): number | null {
  if (!s) return null;
  const t = s.toLowerCase();
  if (/principal|director|head of/.test(t)) return 5;
  for (const [re, lvl] of SENIORITY) if (re.test(t)) return lvl;
  return null;
}
function profileLevel(p: UserProfile): number | null {
  const explicit = seniorityLevel(p.seniority) ?? seniorityLevel(p.currentRole);
  if (explicit != null) return explicit;
  const y = p.yearsExperience;
  if (y == null) return null;
  return y < 1 ? 0 : y < 3 ? 1 : y < 5 ? 2 : y < 9 ? 3 : 4;
}
const LANG_RANK: Record<string, number> = {
  a1: 1, a2: 2, b1: 3, b2: 4, c1: 5, c2: 6, basic: 2, elementary: 2, beginner: 1, intermediate: 3, conversational: 3, 'professional working': 4,
  professional: 4, advanced: 5, fluent: 5, 'full professional': 5, bilingual: 6, native: 6, 'native or bilingual': 6,
};
const langRank = (l: string | null) => {
  if (!l) return null;
  const t = l.toLowerCase().trim();
  if (LANG_RANK[t] != null) return LANG_RANK[t];
  const cefr = /\b([abc][12])\b/.exec(t); // e.g. "C1 (fluent)"
  if (cefr) return LANG_RANK[cefr[1]];
  const word = Object.keys(LANG_RANK).sort((a, b) => b.length - a.length).find((k) => new RegExp(`\\b${k}\\b`).test(t));
  return word ? LANG_RANK[word] : t.includes('good') ? 4 : null;
};

// ---------- requirement evaluation ----------
function evalRequirement(
  req: { text: string; skills: string[] }, importance: 'must' | 'nice', skillSet: Set<string>, ai: Map<string, MatchAnalysis['requirementAssessments'][number]>,
): ReqOutcome {
  const aiA = ai.get(req.text.trim().toLowerCase());
  const reqSkills = req.skills.map(normSkill).filter(Boolean);
  if (reqSkills.length) {
    const hits = reqSkills.filter((s) => skillSet.has(s));
    if (hits.length === reqSkills.length) return { text: req.text, status: 'match', source: 'deterministic', evidence: `Profile lists: ${hits.join(', ')}`, importance };
    if (aiA && aiA.status !== 'unknown') return fromAi(req.text, aiA, importance);
    if (hits.length) return { text: req.text, status: 'partial', source: 'deterministic', evidence: `Profile lists ${hits.join(', ')}; not found: ${reqSkills.filter((s) => !hits.includes(s)).join(', ')}`, importance };
    return { text: req.text, status: 'gap', source: 'deterministic', evidence: `Not found in profile: ${reqSkills.join(', ')}`, importance };
  }
  if (aiA && aiA.status !== 'unknown') return fromAi(req.text, aiA, importance);
  return { text: req.text, status: 'insufficient', source: 'deterministic', evidence: null, importance };
}
function fromAi(text: string, a: MatchAnalysis['requirementAssessments'][number], importance: 'must' | 'nice'): ReqOutcome {
  // An AI "match" without any cited profile evidence is not trusted as a full match.
  const status: Status = a.status === 'match' && !a.evidence.trim() ? 'partial' : (a.status as Status);
  return { text, status, source: 'ai', evidence: a.evidence.trim() || null, importance };
}

// ---------- main ----------
export interface MatchOptions { weights?: Weights; now?: Date; profileVersion: string }

export function computeMatch(job: NormalizedJob, profile: UserProfile, analysis: MatchAnalysis | null, opts: MatchOptions): JobMatchResult {
  const weights = normalizeWeights(opts.weights ?? DEFAULT_WEIGHTS);
  const skillSet = profileSkillSet(profile);
  const aiMap = new Map((analysis?.requirementAssessments ?? []).map((a) => [a.requirement.trim().toLowerCase(), a]));

  const allReqs = [
    ...job.requirements.mustHave.map((r) => ({ r, imp: 'must' as const })),
    ...job.requirements.niceToHave.map((r) => ({ r, imp: 'nice' as const })),
  ];
  // Soft skills / attitudes (no concrete technology, not education/experience/certification) can't be verified from a CV:
  // never scored, never a gap; reported as "improvements" to weave into the CV.
  const isSoft = (r: { kind: string; skills: string[] }) => r.skills.map(normSkill).filter(Boolean).length === 0 && (r.kind === 'other' || r.kind === 'skill');
  const improvements = [...new Set(allReqs.filter(({ r }) => isSoft(r)).map(({ r }) => r.text))];
  const outcomes = allReqs.filter(({ r }) => !isSoft(r)).map(({ r, imp }) => ({ o: evalRequirement(r, imp, skillSet, aiMap), kind: r.kind }));
  const techOut = outcomes.filter((x) => x.kind === 'skill' || x.kind === 'certification' || x.kind === 'other');
  const expOut = outcomes.filter((x) => x.kind === 'experience' || x.kind === 'education');
  const reqWeight = (o: ReqOutcome) => (o.importance === 'must' ? 2 : 1);

  const technical = wavg(techOut.map(({ o }) => ({ s: STATUS_SCORE[o.status], w: reqWeight(o) })));

  // experience
  const expItems: { s: number | null; w: number }[] = expOut.map(({ o }) => ({ s: STATUS_SCORE[o.status], w: reqWeight(o) }));
  const yearsOutcomes: ReqOutcome[] = [];
  const skillYears = new Map(Object.entries(profile.skillYears).map(([k, v]) => [normSkill(k), v]));
  for (const e of job.requirements.experience) {
    if (e.minYears == null) continue;
    const area = normSkill(e.area);
    const general = !area || /general|total|overall|professional|industry|relevant|software|engineering|development|experience/.test(area) && !skillSet.has(area);
    let have: number | null = null;
    let status: Status = 'insufficient';
    let evidence: string | null = null;
    if (general) have = profile.yearsExperience;
    else if (skillYears.has(area)) have = skillYears.get(area)!;
    else if (!skillSet.has(area)) { status = 'gap'; evidence = `"${e.area}" not found in profile`; }
    if (have != null) {
      const ratio = have / Math.max(e.minYears, 0.01);
      status = ratio >= 1 ? 'match' : ratio >= 0.75 ? 'partial' : 'gap';
      evidence = `Profile: ${have}y, required: ${e.minYears}y`;
    }
    const o: ReqOutcome = { text: `${e.minYears}+ years ${e.area}`.trim(), status, source: 'deterministic', evidence, importance: 'must' };
    yearsOutcomes.push(o);
    expItems.push({ s: STATUS_SCORE[status], w: 2 });
  }
  const jl = seniorityLevel(job.metadata.seniority) ?? seniorityLevel(job.metadata.title);
  const pl = profileLevel(profile);
  if (jl != null && pl != null) {
    const d = jl - pl;
    const s = d <= 0 ? 1 : d === 1 ? 0.5 : 0;
    expItems.push({ s, w: 2 });
    yearsOutcomes.push({ text: `Seniority: ${job.metadata.seniority ?? job.metadata.title}`, status: s === 1 ? 'match' : s === 0.5 ? 'partial' : 'gap', source: 'deterministic', evidence: `Role level ${jl} vs profile level ${pl}`, importance: 'must' });
  }
  const experience = wavg(expItems);

  // responsibilities
  let responsibilities: number | null = null;
  const respNotes: string[] = [];
  if (analysis?.responsibilityAlignment.score != null) {
    responsibilities = clamp01(analysis.responsibilityAlignment.score);
    respNotes.push(analysis.responsibilityAlignment.rationale);
  } else if (job.responsibilities.length >= 2) {
    const terms = [...skillSet, ...profile.preferredRoles.map((r) => r.toLowerCase()), profile.currentRole.toLowerCase()].filter(Boolean);
    if (terms.length) {
      const hit = job.responsibilities.filter((r) => terms.some((t) => containsWord(r, t))).length;
      responsibilities = clamp01(hit / job.responsibilities.length);
    }
  }

  // location
  const locItems: { s: number | null; w: number }[] = [];
  const violations: string[] = [];
  const hc = profile.hardConstraints;
  const wm = job.location.workModel;
  if (wm !== 'unknown' && profile.preferredWorkModels.length) {
    const pm = profile.preferredWorkModels.filter((m) => m !== 'unknown');
    locItems.push({ s: pm.includes(wm) ? 1 : (wm === 'hybrid' && (pm.includes('remote') || pm.includes('onsite'))) ? 0.5 : 0, w: 2 });
  }
  const jobPlaces = [job.location.city, job.location.country].filter((x): x is string => !!x).map((x) => x.toLowerCase());
  if (wm !== 'remote' && jobPlaces.length && profile.preferredLocations.length) {
    const prefs = profile.preferredLocations.map((x) => x.toLowerCase());
    locItems.push({ s: prefs.some((p) => jobPlaces.some((j) => j.includes(p) || p.includes(j))) ? 1 : 0, w: 2 });
  }
  if (wm === 'remote' && job.location.remoteRestrictions.length && profile.preferredLocations.length) {
    const prefs = profile.preferredLocations.map((x) => x.toLowerCase());
    const ok = job.location.remoteRestrictions.some((r) => prefs.some((p) => r.toLowerCase().includes(p) || p.includes(r.toLowerCase())));
    locItems.push({ s: ok ? 1 : 0.25, w: 1 });
  }
  const location = wavg(locItems);

  // language
  const langItems: { s: number | null; w: number }[] = [];
  const langOutcomes: ReqOutcome[] = [];
  for (const lr of job.requirements.languages) {
    const { status, evidence } = languageStatus(lr, profile);
    langOutcomes.push({ text: `${lr.language}${lr.level ? ` (${lr.level})` : ''}`, status, source: 'deterministic', evidence, importance: lr.required ? 'must' : 'nice' });
    langItems.push({ s: STATUS_SCORE[status], w: lr.required ? 2 : 1 });
  }
  const language = wavg(langItems);

  // hard constraints (never averaged away)
  if (hc.allowedWorkModels.length && wm !== 'unknown' && !hc.allowedWorkModels.includes(wm)) violations.push(`Work model "${wm}" is not in your allowed list (${hc.allowedWorkModels.join(', ')})`);
  if (hc.allowedCountries.length && job.location.country && wm !== 'remote' && !hc.allowedCountries.some((c) => c.toLowerCase() === job.location.country!.toLowerCase())) violations.push(`Country "${job.location.country}" is not in your allowed list`);
  if (hc.minSalary != null && job.compensation.maximum != null && (!hc.salaryCurrency || !job.compensation.currency || hc.salaryCurrency.toLowerCase() === job.compensation.currency.toLowerCase()) && job.compensation.maximum < hc.minSalary)
    violations.push(`Maximum salary ${job.compensation.maximum} is below your minimum ${hc.minSalary}`);
  const hay = `${job.metadata.title} ${job.metadata.company ?? ''} ${job.rawDescription}`;
  for (const k of hc.excludedKeywords) if (k.trim() && containsWord(hay, k.trim())) violations.push(`Contains excluded keyword "${k.trim()}"`);
  if (job.metadata.company) for (const c of hc.excludedCompanies) if (c.trim() && job.metadata.company.toLowerCase().includes(c.trim().toLowerCase())) violations.push(`Company "${job.metadata.company}" is excluded`);

  // weighted score from available categories only
  const cats: Record<Category, number | null> = { technical, experience, responsibilities, location, language };
  const present = CATEGORIES.filter((c) => cats[c] != null && weights[c] > 0);
  const wsum = present.reduce((a, c) => a + weights[c], 0);
  const coverage = present.reduce((a, c) => a + weights[c], 0); // weights sum to 1
  const rawScore = wsum > 0 ? round(100 * present.reduce((a, c) => a + weights[c] * (cats[c] as number), 0) / wsum) : null;
  const weightsUsed: Record<string, number> = Object.fromEntries(present.map((c) => [c, round(weights[c] / wsum, 4)]));

  const allOut = [...techOut.map((x) => x.o), ...expOut.map((x) => x.o), ...yearsOutcomes, ...langOutcomes];
  const knownRatio = allOut.length ? allOut.filter((o) => o.status !== 'insufficient').length / allOut.length : 0.5;
  const confidence = round(clamp01(coverage * (0.4 + 0.6 * knownRatio) * (0.6 + 0.4 * job.confidence) * (analysis ? 1 : 0.9)), 2);

  const insufficientData = rawScore == null || coverage < 0.3;
  const capped = !insufficientData && violations.length > 0 && rawScore! > 39;
  const overallScore = insufficientData ? null : capped ? 39 : rawScore;
  const label: JobMatchResult['label'] = insufficientData ? 'insufficient'
    : violations.length ? 'blocked' : overallScore! >= 85 ? 'strong' : overallScore! >= 70 ? 'good' : overallScore! >= 50 ? 'partial' : 'weak';

  const texts = (s: Status) => allOut.filter((o) => o.status === s).map((o) => o.text);
  const matched = texts('match'); const missing = texts('gap'); const partial = texts('partial'); const insufficient = texts('insufficient');
  const strengths = [...(analysis?.strengths ?? []), ...matched.slice(0, 3).map((m) => `Matches: ${m}`)].slice(0, 8);
  const concerns = [...(analysis?.concerns ?? []), ...missing.slice(0, 3).map((m) => `Gap: ${m}`)].slice(0, 8);

  const parts: string[] = [];
  if (overallScore == null) parts.push('Not enough information in this posting or profile to compute a reliable score.');
  else parts.push(`Score ${overallScore}/100 from ${present.map((c) => `${c} ${round((cats[c] as number) * 100)}`).join(', ')} (weights renormalised over assessable categories).`);
  if (violations.length) parts.push(`Hard constraint violation${violations.length > 1 ? 's' : ''}: ${violations.join('; ')}. Score capped${capped ? ` (raw ${rawScore})` : ''}.`);
  if (insufficient.length) parts.push(`${insufficient.length} requirement(s) could not be assessed and were not counted against you.`);
  if (respNotes[0]) parts.push(respNotes[0]);

  return {
    schemaVersion: MATCH_SCHEMA_VERSION, jobId: job.id, profileVersion: opts.profileVersion, configVersion: MATCH_CONFIG_VERSION,
    overallScore, rawScore: insufficientData ? null : rawScore, capped, confidence, label,
    categories: { technical: pct(technical), experience: pct(experience), responsibilities: pct(responsibilities), location: pct(location), language: pct(language) },
    weightsUsed, matchedRequirements: matched, missingRequirements: missing, partialMatches: partial, insufficientInfo: insufficient, improvements,
    hardConstraintViolations: violations, strengths, concerns, explanation: parts.join(' '), outcomes: allOut, analyzedAt: (opts.now ?? new Date()).toISOString(),
  };
}
/** Does the profile cover one language requirement? (shared by the score and by the "requires a language I don't speak" flag) */
export function languageStatus(lr: { language: string; level: string | null }, profile: UserProfile): { status: Status; evidence: string | null } {
  const have = profile.languages.find((l) => normSkill(l.language) === normSkill(lr.language));
  if (!have) return profile.languages.length ? { status: 'gap', evidence: `"${lr.language}" not in profile` } : { status: 'insufficient', evidence: null };
  const need = langRank(lr.level); const got = langRank(have.level);
  if (need == null || got == null) return { status: 'match', evidence: `Profile: ${have.language} (${have.level})` };
  return { status: got >= need ? 'match' : got === need - 1 ? 'partial' : 'gap', evidence: `Profile ${have.level} vs required ${lr.level}` };
}
const pct = (n: number | null) => (n == null ? null : round(n * 100));

export function normalizeWeights(w: Weights): Weights {
  const total = CATEGORIES.reduce((a, c) => a + Math.max(0, w[c] || 0), 0);
  if (total <= 0) return { ...DEFAULT_WEIGHTS };
  return Object.fromEntries(CATEGORIES.map((c) => [c, Math.max(0, w[c] || 0) / total])) as Weights;
}
