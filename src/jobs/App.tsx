import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import type { AnalyzedRow, BgRequest, BgResponse } from '../shared/messages';
import { EMPTY_FILTERS, applyFilters, distinct, sortRows, type Filters, type SortKey } from './filter';

async function send<T>(req: BgRequest): Promise<T> {
  const r = (await chrome.runtime.sendMessage(req)) as BgResponse<T>;
  if (!r.ok) throw new Error(r.error.message);
  return r.data;
}
const LABEL: Record<string, string> = { strong: 'Strong', good: 'Good', partial: 'Partial', weak: 'Weak', blocked: 'Blocked', incompatible: 'Not compatible', insufficient: 'Insufficient info' };
const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : '—');
const loc = (r: AnalyzedRow) => [r.job.location.city, r.job.location.country].filter(Boolean).join(', ') || '—';
const salary = (r: AnalyzedRow) => { const c = r.job.compensation; return c.minimum != null || c.maximum != null ? `${c.minimum ?? '?'}–${c.maximum ?? '?'} ${c.currency ?? ''}${c.period ? ` / ${c.period}` : ''}`.trim() : '—'; };
const openUrl = (r: AnalyzedRow) => r.job.source.applyUrl ?? r.job.source.url;

export function App() {
  const [rows, setRows] = useState<AnalyzedRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [f, setF] = useState<Filters>(EMPTY_FILTERS);
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'recent', desc: true });
  const [open, setOpen] = useState<Set<string>>(new Set());

  const load = useCallback(() => { send<AnalyzedRow[]>({ kind: 'listJobs' }).then((r) => { setRows(r); setErr(null); }, (e) => setErr(String(e.message ?? e))); }, []);
  useEffect(() => { load(); window.addEventListener('focus', load); return () => window.removeEventListener('focus', load); }, [load]);

  const shown = useMemo(() => sortRows(applyFilters(rows ?? [], f), sort.key, sort.desc), [rows, f, sort]);
  const opts = useMemo(() => ({
    platform: distinct(rows ?? [], (r) => r.job.source.platform), company: distinct(rows ?? [], (r) => r.job.metadata.company), country: distinct(rows ?? [], (r) => r.job.location.country),
    city: distinct(rows ?? [], (r) => r.job.location.city), seniority: distinct(rows ?? [], (r) => r.job.metadata.seniority), employmentType: distinct(rows ?? [], (r) => r.job.metadata.employmentType),
    workModel: distinct(rows ?? [], (r) => r.job.location.workModel),
  }), [rows]);
  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => setF((x) => ({ ...x, [k]: v }));
  const setFlag = async (r: AnalyzedRow, flag: 'language' | 'notCompatible', value: boolean | null) => {
    try { await send({ kind: 'setFlag', key: r.jobId, flag, value }); load(); } catch (e) { setErr(String((e as Error).message)); }
  };
  const toggleApplied = async (r: AnalyzedRow) => {
    const applied = !r.applied;
    setRows((all) => (all ?? []).map((x) => (x.jobId === r.jobId ? { ...x, applied, appliedAt: applied ? new Date().toISOString() : null } : x)));
    try { await send({ kind: 'setApplied', key: r.jobId, applied }); } catch (e) { setErr(String((e as Error).message)); load(); }
  };
  const sortBtn = (key: SortKey, label: string) => (
    <button aria-label={`Sort by ${label}`} onClick={() => setSort((s) => ({ key, desc: s.key === key ? !s.desc : key !== 'title' && key !== 'company' }))}>
      {label}{sort.key === key ? (sort.desc ? ' ↓' : ' ↑') : ''}
    </button>);
  const Sel = ({ k, label, values, any = 'Any' }: { k: keyof Filters; label: string; values: string[]; any?: string }) => (
    <label>{label}<select value={f[k] as string} onChange={(e) => set(k, e.target.value as never)}><option value="">{any}</option>{values.map((v) => <option key={v} value={v}>{v}</option>)}</select></label>);

  const applied = (rows ?? []).filter((r) => r.applied).length;
  return (
    <main>
      <h1>Analyzed jobs</h1>
      <div className="mut">{rows ? `${rows.length} analyzed · ${applied} applied · scored against your current profile` : 'Loading…'}</div>
      {err && <div className="alert" role="alert">{err}</div>}

      <section className="bar" aria-label="Filters">
        <label className="wide">Search<input type="search" placeholder="title, company, skill, location…" value={f.q} onChange={(e) => set('q', e.target.value)} /></label>
        <label>Application<select value={f.applied} onChange={(e) => set('applied', e.target.value as Filters['applied'])}><option value="all">All</option><option value="not-applied">Not applied</option><option value="applied">Applied</option></select></label>
        <label>Min score ({f.minScore})<input type="range" min={0} max={100} step={5} value={f.minScore} onChange={(e) => set('minScore', Number(e.target.value))} /></label>
        <label>Match<select value={f.label} onChange={(e) => set('label', e.target.value)}><option value="">Any</option>{Object.entries(LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <Sel k="workModel" label="Work model" values={opts.workModel} />
        <Sel k="platform" label="Source" values={opts.platform} />
        <Sel k="company" label="Company" values={opts.company} />
        <Sel k="country" label="Country" values={opts.country} />
        <Sel k="city" label="City" values={opts.city} />
        <Sel k="seniority" label="Seniority" values={opts.seniority} />
        <Sel k="employmentType" label="Employment type" values={opts.employmentType} />
        <label>Hard constraints<select value={f.violations} onChange={(e) => set('violations', e.target.value as Filters['violations'])}><option value="all">Any</option><option value="without">No violations</option><option value="with">With violations</option></select></label>
        <label>Language<select value={f.language} onChange={(e) => set('language', e.target.value as Filters['language'])}><option value="all">Any</option><option value="none">No language blocker</option><option value="requires">Requires a language I lack</option></select></label>
        <label>NotCompatibl<select value={f.notCompatible} onChange={(e) => set('notCompatible', e.target.value as Filters['notCompatible'])}><option value="all">Show all</option><option value="hide">Hide not compatible</option><option value="only">Only not compatible</option></select></label>
        <label>Analyzed<select value={f.analyzedWithin} onChange={(e) => set('analyzedWithin', e.target.value as Filters['analyzedWithin'])}><option value="all">Any time</option><option value="1">Last 24 h</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option></select></label>
      </section>
      <div className="tools">
        <span>{shown.length} of {rows?.length ?? 0} shown</span>
        <button onClick={() => setF(EMPTY_FILTERS)}>Reset filters</button><button onClick={load}>Refresh</button>
      </div>

      {rows && rows.length === 0 && !err ? <div className="empty">No analyzed jobs yet. Open a job on LinkedIn, Greenhouse or Lever and press Analyze (and make sure your profile is saved).</div> : (
        <table>
          <thead><tr>
            <th>{sortBtn('score', 'Score')}</th><th>{sortBtn('title', 'Job')}</th><th>{sortBtn('company', 'Company')}</th><th>Location</th><th>Work</th><th>Level</th><th>Salary</th>
            <th>Source</th><th>{sortBtn('recent', 'Analyzed')}</th><th>Applied</th><th>Flags</th><th aria-label="Details" />
          </tr></thead>
          <tbody>
            {shown.map((r) => {
              const res = r.result, isOpen = open.has(r.jobId);
              return (
                <Fragment key={r.jobId}>
                  <tr className="row">
                    <td><span className={`score s-${res.label === 'insufficient' ? 'weak' : res.label}`}>{res.overallScore ?? '—'}{res.overallScore != null ? '%' : ''}</span><div className="mut">{LABEL[res.label]}</div></td>
                    <td><a className="title" href={openUrl(r)} target="_blank" rel="noopener noreferrer" title="Open the job / application page">{r.job.metadata.title}</a>
                      {res.hardConstraintViolations.length > 0 && <div className="mut" style={{ color: 'var(--bad)' }}>⚠ {res.hardConstraintViolations.length} hard constraint violation(s)</div>}</td>
                    <td>{r.job.metadata.company ?? '—'}</td><td>{loc(r)}</td><td>{r.job.location.workModel === 'unknown' ? '—' : r.job.location.workModel}</td>
                    <td>{[r.job.metadata.seniority, r.job.metadata.employmentType].filter(Boolean).join(' · ') || '—'}</td><td>{salary(r)}</td><td>{r.job.source.platform}</td>
                    <td>{fmtDate(r.analyzedAt)}</td>
                    <td><label><input type="checkbox" checked={r.applied} onChange={() => toggleApplied(r)} aria-label={`Applied to ${r.job.metadata.title}`} /> <span className={r.applied ? 'applied' : 'mut'}>{r.applied ? 'Applied' : 'Not applied'}</span></label>
                      {r.applied && <div className="mut">{fmtDate(r.appliedAt)}</div>}</td>
                    <td>
                      <label title={r.flags.language.detected.length ? `Detected: ${r.flags.language.detected.join(', ')}` : 'Nothing detected in the posting'}><input type="checkbox" checked={r.flags.language.active} onChange={(e) => setFlag(r, 'language', e.target.checked === r.flags.language.detected.length > 0 ? null : e.target.checked)} aria-label={`Requires a language I do not speak: ${r.job.metadata.title}`} /> <span className={r.flags.language.active ? 'applied' : 'mut'}>Language{r.flags.language.detected.length ? `: ${r.flags.language.detected.join(', ')}` : ''}</span></label>
                      <div><label><input type="checkbox" checked={r.flags.notCompatible} onChange={(e) => setFlag(r, 'notCompatible', e.target.checked)} aria-label={`Not compatible: ${r.job.metadata.title}`} /> <span className={r.flags.notCompatible ? 'applied' : 'mut'}>NotCompatibl</span></label></div></td>
                    <td><button aria-expanded={isOpen} onClick={() => setOpen((s) => { const n = new Set(s); if (n.has(r.jobId)) n.delete(r.jobId); else n.add(r.jobId); return n; })}>{isOpen ? 'Hide' : 'Details'}</button></td>
                  </tr>
                  {isOpen && <tr className="detail"><td colSpan={12}><Detail r={r} /></td></tr>}
                </Fragment>);
            })}
          </tbody>
        </table>)}
    </main>);
}

function Detail({ r }: { r: AnalyzedRow }) {
  const res = r.result, j = r.job;
  const chips = (a: string[], c: string) => a.length ? a.map((x, i) => <span key={i} className={`chip ${c}`}>{x}</span>) : <span className="mut">None</span>;
  const list = (a: string[]) => a.length ? <ul>{a.map((x, i) => <li key={i}>{x}</li>)}</ul> : <span className="mut">None</span>;
  return (
    <div className="grid">
      <div>
        <h4>Breakdown (confidence {Math.round(res.confidence * 100)}%)</h4>
        {Object.entries(res.categories).map(([k, v]) => <div className="catbar" key={k}><span>{k}</span><div className="track"><div className="fill" style={{ width: `${v ?? 0}%` }} /></div><span className="mut">{v ?? 'n/a'}</span></div>)}
        {res.capped && <div className="mut">Raw score {res.rawScore} was capped by a hard constraint.</div>}
        {res.hardConstraintViolations.length > 0 && <div className="alert"><b>Hard constraints</b>{list(res.hardConstraintViolations)}</div>}
        <h4>Summary</h4><div>{res.explanation}</div>
        <h4>Job info</h4>
        <div className="mut">Extraction confidence {Math.round(j.confidence * 100)}% · language {j.metadata.descriptionLanguage ?? '—'} · job page <a href={j.source.url} target="_blank" rel="noopener noreferrer">link</a>{j.source.applyUrl && <> · apply <a href={j.source.applyUrl} target="_blank" rel="noopener noreferrer">link</a></>}</div>
        {j.location.remoteRestrictions.length > 0 && <div className="mut">Remote restrictions: {j.location.remoteRestrictions.join(', ')}</div>}
      </div>
      <div><h4>Matched</h4>{chips(res.matchedRequirements, 'ok')}<h4>Partial</h4>{chips(res.partialMatches, 'part')}<h4>Missing</h4>{chips(res.missingRequirements, 'gap')}<h4>Insufficient information</h4>{chips(res.insufficientInfo, '')}</div>
      <div><h4>Strengths</h4>{list(res.strengths)}<h4>Concerns</h4>{list(res.concerns)}<h4>Responsibilities</h4>{list(j.responsibilities)}</div>
      <div><h4>Must have</h4>{list(j.requirements.mustHave.map((x) => `${x.text}${x.explicit ? '' : ' (inferred)'}`))}<h4>Nice to have</h4>{list(j.requirements.niceToHave.map((x) => `${x.text}${x.explicit ? '' : ' (inferred)'}`))}
        <h4>Languages</h4>{list(j.requirements.languages.map((l) => `${l.language}${l.level ? ` (${l.level})` : ''}${l.required ? '' : ' – optional'}`))}
        <h4>Experience</h4>{list(j.requirements.experience.map((e) => `${e.area}: ${e.minYears ?? '?'}${e.maxYears ? `–${e.maxYears}` : '+'} years`))}</div>
    </div>);
}
