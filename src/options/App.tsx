import { useCallback, useEffect, useState } from 'react';
import type { ProviderInfo } from '../shared/protocol';
import type { ProfileSummary, StateInfo } from '../shared/messages';
import { CATEGORIES, emptyDocs, type ApplicationDocs, type ResumeParseAI, type UserProfile } from '../shared/schemas';
import { DEFAULT_WEIGHTS, type Settings } from '../shared/settings';
import { emptyFormData, type AnswerEntry, type Applicant, type FormData } from '../shared/forms';
import { send } from './api';
import { emptyProfile, normalizeWeights, resumeToProfileDraft, validateProfile } from './mapping';
import { pdfToText } from './pdf';
import { ProfileForm } from './ProfileForm';

const HOST_HELP = 'Run `npm run setup` (registers the native host) then `npm run doctor`, and reload the extension.';

function useMsg() {
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  return { msg, ok: (text: string) => setMsg({ kind: 'ok', text }), err: (e: unknown) => setMsg({ kind: 'err', text: e instanceof Error ? e.message : String(e) }), clear: () => setMsg(null) };
}
function Msg({ m }: { m: { kind: 'ok' | 'err'; text: string } | null }) {
  return m ? <p role={m.kind === 'err' ? 'alert' : 'status'} className={m.kind}>{m.text}</p> : null;
}

export function App() {
  const [state, setState] = useState<StateInfo | null>(null);
  const [providers, setProviders] = useState<ProviderInfo[] | null>(null);
  const [profile, setProfile] = useState<UserProfile>(emptyProfile());
  const [profiles, setProfiles] = useState<ProfileSummary[]>([]);
  const [profileName, setProfileName] = useState('');
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [docs, setDocs] = useState<ApplicationDocs>(emptyDocs());
  const [docsDirty, setDocsDirty] = useState(false);
  const [form, setForm] = useState<FormData>(emptyFormData());
  const [formDirty, setFormDirty] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const general = useMsg(), host = useMsg(), resume = useMsg(), prof = useMsg(), cache = useMsg(), docMsg = useMsg(), formMsg = useMsg();

  useEffect(() => {
    send<StateInfo>({ kind: 'getState' }).then(setState).catch(general.err);
    send<ProfileSummary[]>({ kind: 'listProfiles' }).then(async (list) => {
      setProfiles(list); const active = list.find((p) => p.active);
      if (active) { setProfile(active.profile); setDocs(await send<ApplicationDocs>({ kind: 'getProfileDocs', id: active.id })); }
    }).catch(general.err);
    send<FormData>({ kind: 'getForm' }).then(setForm).catch(general.err);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const saveSettings = useCallback(async (patch: Partial<Settings>) => {
    try {
      await send({ kind: 'saveSettings', settings: patch });
      setState((s) => (s ? { ...s, settings: { ...s.settings, ...patch } } : s));
    } catch (e) { general.err(e); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!state) return <main><h1>JobMatch Local</h1><Msg m={general.msg} /><p className="mut">Loading…</p></main>;
  const s = state.settings;

  const checkHost = async () => {
    host.clear();
    try {
      await send({ kind: 'pingHost' });
      const list = await send<ProviderInfo[]>({ kind: 'discoverProviders' });
      setProviders(list);
      host.ok('Native host reachable.');
    } catch (e) { host.err(new Error(`${(e as Error).message}. ${HOST_HELP}`)); }
  };

  const onPdf = async (file: File | undefined) => {
    if (!file) return;
    resume.clear(); setBusy(true);
    try {
      if (!s.acknowledgedPrivacy) throw new Error('Please acknowledge the privacy notice first: the resume text is passed to your AI CLI.');
      const text = await pdfToText(await file.arrayBuffer());
      if (text.length < 20) throw new Error('No extractable text found in this PDF (scanned image?).');
      const ai = await send<ResumeParseAI>({ kind: 'parseResume', text });
      setProfile((p) => resumeToProfileDraft(ai, p));
      setDirty(true);
      resume.ok('Resume parsed into the form below. Review, correct, then Save profile.');
    } catch (e) { resume.err(e); } finally { setBusy(false); }
  };

  const saveProfile = async () => {
    prof.clear();
    const v = validateProfile(profile);
    if (!v.ok) return prof.err(new Error(v.errors.join('; ')));
    try {
      await send({ kind: 'saveProfile', profile: v.profile });
      setProfiles(await send<ProfileSummary[]>({ kind: 'listProfiles' }));
      setDirty(false);
      prof.ok('Profile saved. Existing results are kept (scores are recomputed with the new profile); new and re-run analyses use it.');
    } catch (e) { prof.err(e); }
  };

  const editDoc = (patch: Partial<ApplicationDocs>) => { setDocs((d) => ({ ...d, ...patch })); setDocsDirty(true); };
  const saveDocs = async () => {
    docMsg.clear();
    try { const active = profiles.find((p) => p.active); if (!active) throw new Error('Create a profile first.'); setDocs(await send<ApplicationDocs>({ kind: 'saveProfileDocs', id: active.id, docs })); setDocsDirty(false); docMsg.ok('Documents saved locally.'); } catch (e) { docMsg.err(e); }
  };
  const activate = async (id: string) => {
    try { await send({ kind: 'selectProfile', id }); const list = await send<ProfileSummary[]>({ kind: 'listProfiles' }); setProfiles(list); const active = list.find((p) => p.active)!; setProfile(active.profile); setDocs(await send<ApplicationDocs>({ kind: 'getProfileDocs', id })); setDirty(false); setDocsDirty(false); }
    catch (e) { general.err(e); }
  };
  const addProfile = async () => {
    try { const name = profileName.trim() || `Profile ${profiles.length + 1}`; const rec = await send<{ id: string }>({ kind: 'createProfile', name, profile: emptyProfile() }); setProfileName(''); await activate(rec.id); }
    catch (e) { prof.err(e); }
  };
  const removeProfile = async () => {
    const active = profiles.find((p) => p.active); if (!active || profiles.length < 2) return;
    try { await send({ kind: 'deleteProfile', id: active.id }); const list = await send<ProfileSummary[]>({ kind: 'listProfiles' }); setProfiles(list); const next = list.find((p) => p.active)!; setProfile(next.profile); setDocs(await send<ApplicationDocs>({ kind: 'getProfileDocs', id: next.id })); }
    catch (e) { prof.err(e); }
  };
  const editApplicant = (patch: Partial<Applicant>) => { setForm((f) => ({ ...f, applicant: { ...f.applicant, ...patch } })); setFormDirty(true); };
  const editAnswer = (id: string, patch: Partial<AnswerEntry>) => { setForm((f) => ({ ...f, answers: f.answers.map((a) => (a.id === id ? { ...a, ...patch } : a)) })); setFormDirty(true); };
  const addAnswer = () => { setForm((f) => ({ ...f, answers: [...f.answers, { id: `a${Date.now().toString(36)}`, question: '', answer: '', source: 'user' }] })); setFormDirty(true); };
  const saveForm = async () => {
    formMsg.clear();
    try {
      const cleaned = { ...form, answers: form.answers.filter((a) => a.question.trim() && a.answer.trim()) };
      setForm(await send<FormData>({ kind: 'saveForm', form: cleaned })); setFormDirty(false); formMsg.ok('Saved locally.');
    } catch (e) { formMsg.err(e); }
  };
  const draftBank = async () => {
    formMsg.clear(); setDrafting(true);
    try {
      if (!s.acknowledgedPrivacy) throw new Error('Please acknowledge the privacy notice first: your CV is passed to your AI CLI.');
      const drafts = await send<AnswerEntry[]>({ kind: 'draftAnswers' });
      const have = new Set(form.answers.map((a) => a.question.toLowerCase()));
      const fresh = drafts.filter((d) => !have.has(d.question.toLowerCase()));
      setForm((f) => ({ ...f, answers: [...f.answers, ...fresh] })); setFormDirty(true);
      formMsg.ok(`${fresh.length} draft answer${fresh.length === 1 ? '' : 's'} added. They are written from your CV only: edit them, then Save.`);
    } catch (e) { formMsg.err(e); } finally { setDrafting(false); }
  };
  const onCvPdf = async (file: File | undefined) => {
    if (!file) return;
    docMsg.clear();
    try {
      const text = await pdfToText(await file.arrayBuffer());
      if (text.length < 20) throw new Error('No extractable text found in this PDF (scanned image?).');
      editDoc({ baseCv: text });
      docMsg.ok('CV text loaded locally. Check the line breaks / headings, then Save documents.');
    } catch (e) { docMsg.err(e); }
  };

  const setWeight = (k: (typeof CATEGORIES)[number], v: number) => saveSettings({ weights: { ...s.weights, [k]: v } });

  return (
    <main>
      <h1>JobMatch Local</h1>
      <p className="mut">Everything is stored locally in this browser. No telemetry, no accounts. · <a href="jobs.html" target="_blank" rel="noopener noreferrer">Open analyzed jobs →</a></p>
      <Msg m={general.msg} />

      <section aria-labelledby="h-priv">
        <h2 id="h-priv">Privacy</h2>
        <p className="notice">Job postings and profile data you analyze are passed to your locally installed AI CLI (Claude Code / Codex), which may transmit them to that provider’s remote model service. The extension never sees or stores your provider credentials.</p>
        <label className="inline"><input type="checkbox" checked={s.acknowledgedPrivacy} onChange={(e) => saveSettings({ acknowledgedPrivacy: e.target.checked })} /> I understand</label>
        <label className="inline"><input type="checkbox" checked={s.enabled} onChange={(e) => saveSettings({ enabled: e.target.checked })} /> Extension enabled on job sites</label>
      </section>

      <section aria-labelledby="h-prov">
        <h2 id="h-prov">AI provider</h2>
        <div className="grid">
          <div><label htmlFor="prov">Provider</label>
            <select id="prov" value={s.provider} onChange={(e) => saveSettings({ provider: e.target.value as Settings['provider'] })}>
              <option value="claude">Claude Code</option><option value="codex">OpenAI Codex CLI</option>
            </select></div>
          <div><label htmlFor="model">Model (optional)</label>
            <input id="model" key={s.provider} type="text" defaultValue={(s.provider === 'codex' ? s.codexModel : s.model) ?? ''} placeholder={s.provider === 'codex' ? 'Codex CLI default' : 'e.g. haiku (empty = CLI default)'} onBlur={(e) => saveSettings(s.provider === 'codex' ? { codexModel: e.target.value.trim() || null } : { model: e.target.value.trim() || null })} /></div>
        </div>
        <div className="row"><button type="button" onClick={checkHost}>Check host connection</button></div>
        <Msg m={host.msg} />
        {providers && (
          <ul aria-label="Detected providers">
            {providers.map((p) => (
              <li key={p.id}><strong>{p.id}</strong>: {p.available ? <span className="ok">available</span> : <span className="err">not available</span>}
                {p.path && <span className="mut"> — {p.path}</span>}{p.version && <span className="mut"> ({p.version})</span>}{p.detail && <span className="mut"> — {p.detail}</span>}</li>
            ))}
          </ul>
        )}
        <p className="mut">Executable paths are configured on the host side (see README: <code>npm run doctor</code>), not in the extension.</p>
      </section>

      <section aria-labelledby="h-an">
        <h2 id="h-an">Analysis</h2>
        <div className="grid">
          <div><label htmlFor="auto">Automatic analysis</label>
            <select id="auto" value={s.autoAnalyze} onChange={(e) => saveSettings({ autoAnalyze: e.target.value as Settings['autoAnalyze'] })}>
              <option value="off">Off (manual)</option><option value="visible">Visible jobs with enough content</option>
            </select></div>
          <div><label htmlFor="conc">Concurrency (1–4)</label>
            <input id="conc" type="number" min={1} max={4} value={s.concurrency} onChange={(e) => saveSettings({ concurrency: Math.min(4, Math.max(1, Number(e.target.value) || 1)) })} /></div>
          <div><label htmlFor="min">Dim jobs below score (0 = off)</label>
            <input id="min" type="number" min={0} max={100} value={s.minScore} onChange={(e) => saveSettings({ minScore: Math.min(100, Math.max(0, Number(e.target.value) || 0)) })} /></div>
        </div>
        <h3>Automatic CV improvement</h3>
        <div className="grid">
          <div><label className="inline"><input type="checkbox" checked={s.autoImproveCv} onChange={(e) => saveSettings({ autoImproveCv: e.target.checked })} /> Run “Improve CV” automatically after an analysis</label></div>
          <div><label htmlFor="autocv">…when the score is at or below (0–100)</label>
            <input id="autocv" type="number" min={0} max={100} value={s.autoImproveCvMaxScore} disabled={!s.autoImproveCv} onChange={(e) => saveSettings({ autoImproveCvMaxScore: Math.min(100, Math.max(0, Number(e.target.value) || 0)) })} /></div>
        </div>
        <p className="mut">Needs your base CV (Documents section) and the privacy acknowledgement. Runs once per fresh analysis (not for cached results, jobs without a score, or jobs flagged NotCompatibl); the CV text is sent to your AI CLI and the files are written by the native host.</p>
        <h3>Score weights</h3>
        <div className="grid">
          {CATEGORIES.map((k) => (
            <div key={k}><label htmlFor={`w-${k}`}>{k} ({Math.round(s.weights[k] * 100)}%)</label>
              <input id={`w-${k}`} type="range" min={0} max={100} value={Math.round(s.weights[k] * 100)} onChange={(e) => setWeight(k, Number(e.target.value) / 100)} /></div>
          ))}
        </div>
        <div className="row">
          <button type="button" onClick={() => saveSettings({ weights: normalizeWeights(s.weights) })}>Normalize to 100%</button>
          <button type="button" onClick={() => saveSettings({ weights: { ...DEFAULT_WEIGHTS } })}>Reset defaults</button>
        </div>
      </section>

      <section aria-labelledby="h-res">
        <h2 id="h-res">Resume</h2>
        <p className="mut">The PDF is read locally in this page. Extracted text is sent only to the selected AI CLI to fill the profile and is not stored.</p>
        <label htmlFor="pdf">Upload PDF resume</label>
        <input id="pdf" type="file" accept="application/pdf" disabled={busy} onChange={(e) => { void onPdf(e.target.files?.[0]); e.target.value = ''; }} />
        {busy && <p role="status" className="mut">Parsing with {s.provider}…</p>}
        <Msg m={resume.msg} />
      </section>

      <section aria-labelledby="h-docs">
        <h2 id="h-docs">Documents (CV &amp; cover letter)</h2>
        <p className="mut">Used by “Improve CV” / “Improve cover letter” on an analyzed job. Stored only in this browser; sent to your AI CLI only when you press one of those buttons. The generated files are written by the native host (default <code>~/Documents/Compatibl/&lt;company-title&gt;/</code>, change with <code>outputDir</code> in the host config.json).</p>
        <label htmlFor="cvpdf">Load base CV text from a PDF (optional, read locally)</label>
        <input id="cvpdf" type="file" accept="application/pdf" onChange={(e) => { void onCvPdf(e.target.files?.[0]); e.target.value = ''; }} />
        <label htmlFor="basecv">Base CV (plain text or markdown) — the only source of facts</label>
        <textarea id="basecv" rows={14} value={docs.baseCv} onChange={(e) => editDoc({ baseCv: e.target.value })} />
        <label htmlFor="notes">Extra facts not in the CV (treated as true)</label>
        <textarea id="notes" rows={4} value={docs.candidateNotes} placeholder="e.g. Go: ran in production at Acme for 2 years (on-call, 99.9% SLA)" onChange={(e) => editDoc({ candidateNotes: e.target.value })} />
        <label htmlFor="tpl">Cover letter template (structure and tone are kept)</label>
        <textarea id="tpl" rows={10} value={docs.coverLetterTemplate} onChange={(e) => editDoc({ coverLetterTemplate: e.target.value })} />
        <label htmlFor="rules">Your own extra rules (optional)</label>
        <textarea id="rules" rows={3} value={docs.extraRules} placeholder="e.g. Never mention my current employer's name in the letter." onChange={(e) => editDoc({ extraRules: e.target.value })} />
        <p className="mut">Built-in rules: no technology, tool, language, certification, employer, date or number is ever added unless it is in your CV or notes; soft skills may be added; every inference is flagged for review.</p>
        <div className="row"><button type="button" className="primary" onClick={saveDocs} disabled={!docsDirty}>Save documents</button></div>
        <Msg m={docMsg.msg} />
      </section>

      <section aria-labelledby="h-form">
        <h2 id="h-form">Application forms</h2>
        <p className="mut">On a job application form the extension offers to fill your details and answer open questions: first from your answer bank (inserted word for word), otherwise an AI draft from your CV. It never submits, never touches gender / ethnicity / disability style fields, and everything is undoable.</p>
        <h3>Applicant details</h3>
        <div className="grid">
          {([['fullName', 'Full name'], ['firstName', 'First name (optional)'], ['lastName', 'Last name (optional)'], ['email', 'Email'], ['phone', 'Phone'], ['location', 'City / location'], ['linkedin', 'LinkedIn URL'], ['github', 'GitHub URL'], ['website', 'Website / portfolio'], ['noticePeriod', 'Notice period / earliest start'], ['salaryExpectation', 'Salary expectation']] as [keyof Applicant, string][]).map(([k, label]) => (
            <div key={k}><label htmlFor={`ap-${k}`}>{label}</label><input id={`ap-${k}`} type="text" value={form.applicant[k]} onChange={(e) => editApplicant({ [k]: e.target.value })} /></div>
          ))}
        </div>
        <label htmlFor="ap-wa">Work authorization (free text)</label>
        <textarea id="ap-wa" rows={2} value={form.applicant.workAuthorization} onChange={(e) => editApplicant({ workAuthorization: e.target.value })} />
        <h3>Answer bank</h3>
        <p className="mut">One entry per question; wording variants and other languages are recognised by meaning. Use <code>{'{{company}}'}</code> and <code>{'{{role}}'}</code> where the answer should name them.</p>
        {form.answers.map((a) => (
          <div key={a.id} className="card">
            <label htmlFor={`aq-${a.id}`}>Question{a.source === 'ai' ? ' (AI draft – review)' : ''}</label>
            <input id={`aq-${a.id}`} type="text" value={a.question} onChange={(e) => editAnswer(a.id, { question: e.target.value })} />
            <label htmlFor={`aa-${a.id}`}>Answer</label>
            <textarea id={`aa-${a.id}`} rows={5} value={a.answer} onChange={(e) => editAnswer(a.id, { answer: e.target.value, source: 'user' })} />
            <div className="row"><button type="button" onClick={() => { setForm((f) => ({ ...f, answers: f.answers.filter((x) => x.id !== a.id) })); setFormDirty(true); }}>Delete</button></div>
          </div>
        ))}
        <div className="row">
          <button type="button" onClick={addAnswer}>Add answer</button>
          <button type="button" onClick={draftBank} disabled={drafting}>{drafting ? 'Drafting…' : 'Draft common answers from my CV'}</button>
          <button type="button" className="primary" onClick={saveForm} disabled={!formDirty}>Save</button>
        </div>
        <Msg m={formMsg.msg} />
      </section>

      <section aria-labelledby="h-prof">
        <h2 id="h-prof">Profiles</h2>
        <div className="grid"><div><label htmlFor="active-profile">Active profile</label><select id="active-profile" value={profiles.find((p) => p.active)?.id ?? ''} onChange={(e) => void activate(e.target.value)}>{profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
          <div><label htmlFor="new-profile">New profile name</label><input id="new-profile" value={profileName} onChange={(e) => setProfileName(e.target.value)} placeholder="e.g. Product Manager" /></div></div>
        <div className="row"><button type="button" onClick={addProfile}>Add profile</button><button type="button" onClick={removeProfile} disabled={profiles.length < 2}>Delete active profile</button></div>
        <p className="mut">Each profile has its own structured details, CV and documents. Job analysis and improvement use the active profile.</p>
        <h3>Profile details</h3>
        <ProfileForm profile={profile} onChange={(p) => { setProfile(p); setDirty(true); }} />
        <div className="row">
          <button type="button" className="primary" onClick={saveProfile} disabled={!dirty}>Save profile</button>
          <span className="mut">Saving a changed profile re-scores jobs; normalized jobs are reused.</span>
        </div>
        <Msg m={prof.msg} />
      </section>

      <section aria-labelledby="h-cache">
        <h2 id="h-cache">Local data</h2>
        <button type="button" onClick={async () => { try { await send({ kind: 'clearCache' }); cache.ok('Cache cleared.'); } catch (e) { cache.err(e); } }}>Clear cached jobs and results</button>
        <Msg m={cache.msg} />
      </section>
    </main>
  );
}
