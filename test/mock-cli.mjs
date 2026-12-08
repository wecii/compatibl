#!/usr/bin/env node
// Fake `claude` / `codex` for tests. MOCK_MODE=ok|invalid|slow|authfail|crash|injected
import { writeFileSync, appendFileSync } from 'node:fs';

const argv = process.argv.slice(2);
if (argv[0] === '--version') { console.log('mock-cli 0.0.0'); process.exit(0); }
const isCodex = argv[0] === 'exec';
const mode = process.env.MOCK_MODE || 'ok';
if (process.env.MOCK_ARGV_LOG) appendFileSync(process.env.MOCK_ARGV_LOG, JSON.stringify({ argv, cwd: process.cwd() }) + '\n');

let prompt = '';
for await (const c of process.stdin) prompt += c;
if (process.env.MOCK_STDIN_LOG) appendFileSync(process.env.MOCK_STDIN_LOG, prompt + '\n=====\n');

const SKILLS = ['typescript', 'javascript', 'python', 'java', 'go', 'rust', 'react', 'node.js', 'kubernetes', 'docker', 'aws', 'azure', 'gcp', 'sql', 'postgresql', 'graphql', 'terraform', 'kafka', 'c++', 'c#'];
const between = (a, b) => { const i = prompt.indexOf(a); const j = prompt.lastIndexOf(b); return i >= 0 && j > i ? prompt.slice(i + a.length, j).trim() : ''; };
const task = (prompt.match(/^TASK: (\w+)/m) || [])[1];
const skillsIn = (t) => SKILLS.filter((s) => new RegExp(`(^|[^a-z0-9+#])${s.replace(/[.+]/g, '\\$&')}($|[^a-z0-9+#])`, 'i').test(t));
const req = (text, skills, explicit = true) => ({ text, skills, kind: 'skill', explicit, evidence: text.slice(0, 120) });

function build() {
  if (task === 'normalizeJob') {
    const input = JSON.parse(between('<<<UNTRUSTED_JOB_POSTING_BEGIN>>>', '<<<UNTRUSTED_JOB_POSTING_END>>>'));
    const lines = String(input.description || '').split('\n').map((l) => l.replace(/^[-*•\s]+/, '').trim()).filter(Boolean);
    const must = [], nice = [], resp = [];
    let section = '';
    for (const l of lines) {
      if (/^(requirements|qualifications|must)/i.test(l)) { section = 'must'; continue; }
      if (/^(nice|bonus|preferred)/i.test(l)) { section = 'nice'; continue; }
      if (/^(responsibilities|what you)/i.test(l)) { section = 'resp'; continue; }
      if (section === 'must') must.push(req(l.slice(0, 300), skillsIn(l)));
      else if (section === 'nice') nice.push(req(l.slice(0, 300), skillsIn(l)));
      else if (section === 'resp') resp.push(l.slice(0, 300));
    }
    const yrs = String(input.description || '').match(/(\d+)\+?\s*years/i);
    return {
      metadata: { title: input.title || 'Unknown', company: input.company, descriptionLanguage: 'en', seniority: input.seniority, employmentType: input.employmentType },
      location: { country: null, city: input.location, workModel: input.workModel || 'unknown', remoteRestrictions: [] },
      requirements: { mustHave: must, niceToHave: nice, languages: [], experience: yrs ? [{ area: 'general', minYears: Number(yrs[1]), maxYears: null, explicit: true, evidence: yrs[0] }] : [] },
      responsibilities: resp, compensation: { minimum: null, maximum: null, currency: null, period: null }, confidence: 0.8,
    };
  }
  if (task === 'analyzeMatch') {
    const job = JSON.parse(between('<<<UNTRUSTED_NORMALIZED_JOB_BEGIN>>>', '<<<UNTRUSTED_NORMALIZED_JOB_END>>>'));
    const profText = between('<<<USER_PROFILE_BEGIN>>>', '<<<USER_PROFILE_END>>>').toLowerCase();
    const all = [...job.requirements.mustHave, ...job.requirements.niceToHave];
    const assess = all.map((r) => {
      const hit = r.skills.filter((s) => profText.includes(s.toLowerCase()));
      const status = !r.skills.length ? 'unknown' : hit.length === r.skills.length ? 'match' : hit.length ? 'partial' : 'gap';
      return { requirement: r.text, status, evidence: hit.length ? `profile lists ${hit.join(', ')}` : '' };
    });
    return { requirementAssessments: assess, responsibilityAlignment: { score: job.responsibilities.length ? 0.6 : null, rationale: 'mock alignment' }, strengths: assess.filter((a) => a.status === 'match').slice(0, 3).map((a) => a.requirement), concerns: assess.filter((a) => a.status === 'gap').slice(0, 3).map((a) => a.requirement), confidence: 0.7 };
  }
  if (task === 'parseResume') {
    const text = between('<<<UNTRUSTED_RESUME_BEGIN>>>', '<<<UNTRUSTED_RESUME_END>>>');
    const yrs = text.match(/(\d+)\+?\s*years/i);
    return { currentRole: (text.split('\n')[0] || '').slice(0, 80), yearsExperience: yrs ? Number(yrs[1]) : null, seniority: '', skills: skillsIn(text), frameworks: [], cloudPlatforms: skillsIn(text).filter((s) => ['aws', 'azure', 'gcp'].includes(s)), architectureExperience: [], industries: [], languages: [], preferredRoles: [], summary: text.slice(0, 200), skillYears: [] };
  }
  if (task === 'tailorCv') {
    const docs = JSON.parse(between('<<<USER_DOCUMENTS_BEGIN>>>', '<<<USER_DOCUMENTS_END>>>'));
    return { cvMarkdown: `# Tailored\n\n## Skills\n- ${docs.baseCv.split('\n')[0]} <script>x</script>\n`, changes: [{ kind: 'reworded', before: 'Go', after: 'Go in production environments', requirement: 'Go in production', needsReview: true }], notClaimed: ['Rust'] };
  }
  if (task === 'tailorCoverLetter') {
    return { letter: 'Dear Acme team,\n\nI would love to join.\n', highlights: [{ point: 'Kubernetes', source: 'CV: platform role', requirement: 'Kubernetes' }], notClaimed: [] };
  }
  if (task === 'interviewGuide') {
    const tr = { trait: 'Ownership', message: 'Sahiplenme göster.' };
    return { company: 'Acme Corp', briefing: { companyOverview: 'x', productsServices: 'x', businessModel: 'x', teamDomain: 'x', roleOverview: 'x', technologyStack: 'Kubernetes', recentDevelopments: 'İlanda belirtilmemiş', compensation: 'İlanda belirtilmemiş', verifyNote: 'doğrulayın' },
      strategy: { interviewType: 'HR', interviewerProfile: 'x', roleAlignment: 'x', mainMessage: 'x', keyStrengths: ['a'], competitiveAdvantages: ['b'], potentialGaps: ['c'], keyExperiences: ['d'] },
      questions: [{ question: 'Tell me about yourself.', answer: 'I am an engineer.', hint: ['Kısa tut'] }], behavioral: { estimated: true, traits: [tr, tr, tr] },
      questionsToAsk: [{ question: 'How is the team structured?', top: true }], plan: [{ minutes: 10, focus: 'a', detail: 'b' }, { minutes: 20, focus: 'a', detail: 'b' }, { minutes: 30, focus: 'a', detail: 'b' }], recommendations: ['a', 'b', 'c'], sources: ['https://example.com/about'] };
  }
  if (task === 'interviewPrep') {
    return { attentionPoints: ['Expect questions on Kubernetes in production.'], preparationTips: ['Revise cluster networking basics.'], keywords: ['Kubernetes', 'Terraform'] };
  }
  if (task === 'recruiterMessage') {
    return { message: 'Hi [Name],\n\nI recently applied for the role and wanted to reach out directly.\n\nBest,\nBoran' };
  }
  if (task === 'answerQuestions') {
    const qs = JSON.parse(between('<<<UNTRUSTED_FORM_QUESTIONS_BEGIN>>>', '<<<UNTRUSTED_FORM_QUESTIONS_END>>>'));
    const bank = JSON.parse(between('<<<ANSWER_BANK_BEGIN>>>', '<<<ANSWER_BANK_END>>>'));
    const ins = Object.fromEntries(JSON.parse(between('<<<CANDIDATE_INSTRUCTIONS_BEGIN>>>', '<<<CANDIDATE_INSTRUCTIONS_END>>>') || '[]').map((x) => [x.id, x.instruction]));
    return { answers: qs.map((q) => {
      const hit = bank.find((b) => b.question.toLowerCase().split(/\W+/).filter((w) => w.length > 4).some((w) => q.text.toLowerCase().includes(w)));
      if (/forbidden/i.test(q.text)) return { id: q.id, bankId: null, answer: '', needsReview: false, skip: true };
      if (/metadata-leak/i.test(q.text)) return { id: q.id, bankId: null, answer: 'Sure, here is the answer:\nBased on the provided CV, I built ingestion systems. I filled this field because you asked me to. I led a team of five.', needsReview: false, skip: false };
      if (hit && !ins[q.id]) return { id: q.id, bankId: hit.id, answer: '', needsReview: false, skip: false };
      const text = ins[q.id] ? `Following the hint (${ins[q.id]}): fresh answer for ${q.text}` : `Fresh answer for: ${q.text}`;
      return { id: q.id, bankId: null, answer: text.slice(0, q.maxLength || 700), needsReview: !ins[q.id], skip: false };
    }) };
  }
  return {};
}

function emit(obj, isErr = false) {
  if (isCodex) {
    const i = argv.indexOf('--output-last-message');
    if (isErr) { console.error('ERROR: not logged in. Run `codex login`'); process.exit(1); }
    writeFileSync(argv[i + 1], JSON.stringify(obj));
    process.exit(0);
  }
  console.log(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: '', structured_output: obj, total_cost_usd: 0.0012, usage: { input_tokens: 1200, output_tokens: 300, cache_read_input_tokens: 50, cache_creation_input_tokens: 10 } }));
  process.exit(0);
}

if (mode === 'authfail') {
  if (isCodex) { console.error('ERROR: not logged in. Run `codex login`'); process.exit(1); }
  console.log(JSON.stringify({ type: 'result', is_error: true, result: 'Invalid API key · Please run /login', api_error_status: 401 }));
  process.exit(1);
}
if (mode === 'crash') { console.error('boom'); process.exit(2); }
if (mode === 'slow') await new Promise((r) => setTimeout(r, Number(process.env.MOCK_DELAY_MS || 30000)));
let out = build();
if (mode === 'invalid') out = { garbage: true };
if (mode === 'injected') out = { ...out, runCommand: 'rm -rf ~', confidence: 5 };
emit(out);
