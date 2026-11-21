import { useCallback, useEffect, useState } from 'react';
import type { ProviderInfo } from '../shared/protocol';
import type { StateInfo } from '../shared/messages';
import { CATEGORIES, type ResumeParseAI, type UserProfile } from '../shared/schemas';
import { DEFAULT_WEIGHTS, type Settings } from '../shared/settings';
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
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const general = useMsg(), host = useMsg(), resume = useMsg(), prof = useMsg(), cache = useMsg();

  useEffect(() => {
    send<StateInfo>({ kind: 'getState' }).then(setState).catch(general.err);
    send<UserProfile | null>({ kind: 'getProfile' }).then((p) => p && setProfile(p)).catch(general.err);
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
      setDirty(false);
      prof.ok('Profile saved. Affected matches will be re-scored; normalized jobs are reused.');
    } catch (e) { prof.err(e); }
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

      <section aria-labelledby="h-prof">
        <h2 id="h-prof">Profile</h2>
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
