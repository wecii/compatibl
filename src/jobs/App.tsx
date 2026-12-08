import { APP_STAGES, STAGE_LABEL, type AppStage } from '../shared/stages';
import { Fragment, useCallback, useEffect, useState } from 'react';
import type { AnalyzedRow, BgRequest, BgResponse, JobsPage, ProfileSummary, SourceInfo } from '../shared/messages';
import { emptyDocs, type InterviewPrep, type ResumeParseAI } from '../shared/schemas';
import { prepText } from '../shared/prep';
import { DEFAULT_FILTERS, type Filters, type SortKey } from './filter';
import { emptyProfile, resumeToProfileDraft } from '../options/mapping';
import { pdfToText } from '../options/pdf';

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

const escapeXml = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!);
const colName = (n: number) => { let s = ''; while (n) { n--; s = String.fromCharCode(65 + n % 26) + s; n = Math.floor(n / 26); } return s; };
function excelCell(value: unknown, style?: number, ref = 'A1') {
  const attr = style ? ` s="${style}"` : '';
  return `<c r="${ref}" t="inlineStr"${attr}><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
}
function exportJobs(rows: AnalyzedRow[]) {
  const headers = ['Title', 'Company', 'Location', 'Work model', 'Seniority', 'Employment type', 'Salary', 'Match score', 'Match', 'Source', 'Job URL', 'Analyzed at', 'Application status', 'Applied at', 'Language flag', 'NotCompatibl'];
  const body = rows.map((r, ri) => {
    const j = r.job;
    const status = r.stage ? STAGE_LABEL[r.stage] : r.applied ? 'Applied' : 'Not applied';
    const statusStyle = r.stage === 'invited' ? 3 : r.stage === 'in-progress' ? 4 : r.stage === 'failed' || r.stage === 'rejected' ? 5 : r.applied ? 2 : 6;
    const values = [
      j.metadata.title, j.metadata.company ?? '', loc(r), j.location.workModel, j.metadata.seniority ?? '', j.metadata.employmentType ?? '', salary(r),
      r.result.overallScore == null ? '' : `${r.result.overallScore}%`, LABEL[r.result.label], j.source.platform, j.source.url, fmtDate(r.analyzedAt),
      status, fmtDate(r.appliedAt), r.flags.language.active ? `Required: ${r.flags.language.detected.join(', ')}` : 'No', r.flags.notCompatible ? 'Yes' : 'No',
    ];
    return `<row r="${ri + 2}">${values.map((v, ci) => excelCell(v, ci === 12 ? statusStyle : undefined, `${colName(ci + 1)}${ri + 2}`)).join('')}</row>`;
  }).join('');
  const header = `<row r="1">${headers.map((h, i) => excelCell(h, 1, `${colName(i + 1)}1`)).join('')}</row>`;
  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView showGridLines="0" workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${headers.map((_, i) => `<col min="${i + 1}" max="${i + 1}" width="${i === 10 ? 42 : i === 0 ? 32 : 20}" customWidth="1"/>`).join('')}</cols><sheetData>${header}${body}</sheetData><autoFilter ref="A1:P${rows.length + 1}"/></worksheet>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="7"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF344054"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFD1FADF"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFD1E9FF"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFEF0C7"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFEE4E2"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF2F4F7"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="hair"><color rgb="FFE4E7EC"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="7"><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0"/><xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0"/><xf numFmtId="0" fontId="2" fillId="4" borderId="1" xfId="0"/><xf numFmtId="0" fontId="2" fillId="5" borderId="1" xfId="0"/><xf numFmtId="0" fontId="2" fillId="6" borderId="1" xfId="0"/><xf numFmtId="0" fontId="0" fillId="7" borderId="1" xfId="0"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Jobs" sheetId="1" r:id="rId1"/></sheets></workbook>`;
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`;
  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
  const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;
  const files = [['[Content_Types].xml', contentTypes], ['_rels/.rels', rootRels], ['xl/workbook.xml', workbook], ['xl/_rels/workbook.xml.rels', workbookRels], ['xl/worksheets/sheet1.xml', xml], ['xl/styles.xml', styles]] as const;
  const blob = new Blob([createZip(files)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const href = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = href; a.download = `jobs-${new Date().toISOString().slice(0, 10)}.xlsx`; a.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(data: Uint8Array) { let c = 0xffffffff; for (const b of data) c = CRC_TABLE[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function createZip(files: readonly (readonly [string, string])[]) {
  const encoder = new TextEncoder(), locals: Uint8Array[] = [], centrals: Uint8Array[] = []; let offset = 0;
  const u16 = (v: number) => [v & 255, v >>> 8 & 255], u32 = (v: number) => [v & 255, v >>> 8 & 255, v >>> 16 & 255, v >>> 24 & 255];
  for (const [name, content] of files) {
    const nb = encoder.encode(name), data = encoder.encode(content), crc = crc32(data);
    const local = new Uint8Array([...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(nb.length), ...u16(0), ...nb, ...data]);
    const central = new Uint8Array([...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(nb.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset), ...nb]);
    locals.push(local); centrals.push(central); offset += local.length;
  }
  const centralSize = centrals.reduce((n, x) => n + x.length, 0), end = new Uint8Array([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(centralSize), ...u32(offset), ...u16(0)]);
  const size = offset + centralSize + end.length, out = new Uint8Array(size); let pos = 0;
  for (const part of [...locals, ...centrals, end]) { out.set(part, pos); pos += part.length; }
  return out.buffer;
}

const PAGE_SIZES = [25, 50, 100];
const NO_OPTS: JobsPage['options'] = { platform: [], company: [], country: [], city: [], seniority: [], employmentType: [], workModel: [] };

export function App() {
  const [page, setPage] = useState<JobsPage | null>(null);
  const [allRows, setAllRows] = useState<AnalyzedRow[]>([]);
  const [offset, setOffset] = useState(0);
  const [limit, setLimit] = useState(25);
  const [err, setErr] = useState<string | null>(null);
  const [f, setF] = useState<Filters>(DEFAULT_FILTERS);
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'score', desc: true });
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [exporting, setExporting] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(true);
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [editingComments, setEditingComments] = useState<Record<string, string>>({});
  const [editDrafts, setEditDrafts] = useState<Record<string, string>>({});
  const [addJobOpen, setAddJobOpen] = useState(false);
  const [addJobBusy, setAddJobBusy] = useState(false);
  const [newJob, setNewJob] = useState({ title: '', company: '', description: '', salary: '', stage: '' as AppStage | '' });
  const [profiles, setProfiles] = useState<ProfileSummary[]>([]);
  const [profilePromptOpen, setProfilePromptOpen] = useState(false);
  const [activeProfileId, setActiveProfileId] = useState('');
  const [addingProfile, setAddingProfile] = useState(false);
  const [newProfileName, setNewProfileName] = useState('');
  const [newProfilePdf, setNewProfilePdf] = useState<File | null>(null);
  const [profileBusy, setProfileBusy] = useState(false);

  const load = useCallback(() => {
    send<AnalyzedRow[]>({ kind: 'listJobs' }).then(setAllRows, (e) => setErr(String(e.message ?? e)));
    send<JobsPage>({ kind: 'listJobs', query: { filters: f, sort, offset, limit } }).then((p) => {
      if (p.total > 0 && offset >= p.total) { setOffset(Math.floor((p.total - 1) / limit) * limit); return; } // page vanished (e.g. rows removed)
      setPage(p); setErr(null);
    }, (e) => setErr(String(e.message ?? e)));
  }, [f, sort, offset, limit]);
  useEffect(() => { load(); window.addEventListener('focus', load); return () => window.removeEventListener('focus', load); }, [load]);
  useEffect(() => {
    let cancelled = false;
    const refreshProfile = async () => {
      const list = await send<ProfileSummary[]>({ kind: 'listProfiles' });
      const id = await send<string | null>({ kind: 'getActiveProfileId' });
      if (cancelled) return;
      setProfiles(list); setActiveProfileId(id ?? ''); setProfilePromptOpen(true);
    };
    void refreshProfile().catch((e) => setErr(String(e.message ?? e)));
    const listener = (message: { kind?: string }) => { if (message.kind === 'settings') { void send<ProfileSummary[]>({ kind: 'listProfiles' }).then(setProfiles).catch(() => {}); setOffset(0); setPage(null); setAllRows([]); } };
    chrome.runtime.onMessage.addListener(listener);
    return () => { cancelled = true; chrome.runtime.onMessage.removeListener(listener); };
  }, []);

  const chooseProfile = async (id: string) => {
    try {
      await send({ kind: 'selectProfile', id }); setActiveProfileId(id);
      const list = await send<ProfileSummary[]>({ kind: 'listProfiles' }); setProfiles(list);
      setProfilePromptOpen(false); setOffset(0); setPage(null); setAllRows([]); load();
    } catch (e) { setErr(String((e as Error).message)); }
  };
  const createProfileFromCv = async () => {
    if (!newProfileName.trim() || !newProfilePdf) { setErr('Enter a profile name and choose a CV PDF.'); return; }
    setProfileBusy(true);
    try {
      const text = await pdfToText(await newProfilePdf.arrayBuffer());
      if (text.length < 20) throw new Error('No extractable text found in this PDF.');
      const state = await send<{ settings: { acknowledgedPrivacy: boolean } }>({ kind: 'getState' });
      if (!state.settings.acknowledgedPrivacy) throw new Error('Acknowledge the privacy notice in extension settings before parsing a CV.');
      const ai = await send<ResumeParseAI>({ kind: 'parseResume', text });
      const rec = await send<{ id: string }>({ kind: 'createProfile', name: newProfileName.trim(), profile: resumeToProfileDraft(ai, emptyProfile()) });
      await send({ kind: 'saveProfileDocs', id: rec.id, docs: { ...emptyDocs(), baseCv: text } });
      setNewProfileName(''); setNewProfilePdf(null); setAddingProfile(false); await chooseProfile(rec.id);
    } catch (e) { setErr(String((e as Error).message)); }
    finally { setProfileBusy(false); }
  };

  const rows = page?.rows ?? null;
  const total = page?.total ?? 0;
  const opts = page?.options ?? NO_OPTS;
  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => { setOffset(0); setF((x) => ({ ...x, [k]: v })); };
  const setFlag = async (r: AnalyzedRow, flag: 'language' | 'notCompatible', value: boolean | null) => {
    try { await send({ kind: 'setFlag', key: r.jobId, flag, value }); load(); } catch (e) { setErr(String((e as Error).message)); }
  };
  const exportAll = async () => {
    setExporting(true);
    try {
      const all = await send<AnalyzedRow[]>({ kind: 'listJobs' });
      exportJobs(all);
    } catch (e) { setErr(String((e as Error).message)); }
    finally { setExporting(false); }
  };
  const changeStage = async (r: AnalyzedRow, stage: AppStage | null) => {
    try {
      await send({ kind: 'setStage', key: r.jobId, stage }); load();
      if (stage === 'invited' && r.stage !== 'invited') {
        const who = window.prompt('Who will interview you? (title, e.g. Recruiter, Engineering Manager)\nOK = prepare the interview PDF, Cancel = skip.', 'Recruiter');
        if (who !== null) { void send({ kind: 'interviewGuide', key: r.jobId, interviewer: who.trim() || 'Recruiter' }).then(load, load); setTimeout(load, 1500); }
      }
    } catch (e) { setErr(String((e as Error).message)); }
  };
  const addComment = async (r: AnalyzedRow) => {
    const text = commentDrafts[r.jobId]?.trim(); if (!text) return;
    try { await send({ kind: 'addApplicationComment', key: r.jobId, text }); setCommentDrafts((x) => ({ ...x, [r.jobId]: '' })); load(); }
    catch (e) { setErr(String((e as Error).message)); }
  };
  const saveComment = async (r: AnalyzedRow, id: string) => {
    const text = editDrafts[id]?.trim(); if (!text) return;
    try { await send({ kind: 'updateApplicationComment', key: r.jobId, commentId: id, text }); setEditingComments((x) => { const n = { ...x }; delete n[id]; return n; }); setEditDrafts((x) => { const n = { ...x }; delete n[id]; return n; }); load(); }
    catch (e) { setErr(String((e as Error).message)); }
  };
  const removeComment = async (r: AnalyzedRow, id: string) => {
    if (!window.confirm('Delete this comment?')) return;
    try { await send({ kind: 'deleteApplicationComment', key: r.jobId, commentId: id }); load(); }
    catch (e) { setErr(String((e as Error).message)); }
  };
  const createJob = async (e: React.FormEvent) => {
    e.preventDefault(); setAddJobBusy(true);
    try { await send({ kind: 'createManualJob', ...newJob, stage: newJob.stage || null }); setNewJob({ title: '', company: '', description: '', salary: '', stage: '' }); setAddJobOpen(false); setOffset(0); load(); }
    catch (e) { setErr(String((e as Error).message)); }
    finally { setAddJobBusy(false); }
  };
  const [msgs, setMsgs] = useState<Record<string, { busy: boolean; text?: string; error?: string }>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const msgText = (r: AnalyzedRow) => msgs[r.jobId]?.text ?? r.recruiterMessage ?? undefined;
  const genMsg = async (r: AnalyzedRow) => {
    setMsgs((m) => ({ ...m, [r.jobId]: { busy: true, text: m[r.jobId]?.text ?? r.recruiterMessage ?? undefined } }));
    try { const text = await send<string>({ kind: 'recruiterMessage', key: r.jobId, note: notes[r.jobId] }); setMsgs((m) => ({ ...m, [r.jobId]: { busy: false, text } })); load(); }
    catch (e) { setMsgs((m) => ({ ...m, [r.jobId]: { busy: false, error: String((e as Error).message) } })); }
  };
  const toggleApplied = async (r: AnalyzedRow) => {
    const applied = !r.applied;
    try { await send({ kind: 'setApplied', key: r.jobId, applied }); load(); } catch (e) { setErr(String((e as Error).message)); }
  };
  const sortBtn = (key: SortKey, label: string) => (
    <button aria-label={`Sort by ${label}`} onClick={() => { setOffset(0); setSort((s) => ({ key, desc: s.key === key ? !s.desc : key !== 'title' && key !== 'company' })); }}>
      {label}{sort.key === key ? (sort.desc ? ' ↓' : ' ↑') : ''}
    </button>);
  const Sel = ({ k, label, values, any = 'Any' }: { k: keyof Filters; label: string; values: string[]; any?: string }) => (
    <label>{label}<select value={f[k] as string} onChange={(e) => set(k, e.target.value as never)}><option value="">{any}</option>{values.map((v) => <option key={v} value={v}>{v}</option>)}</select></label>);

  const from = total === 0 ? 0 : offset + 1, to = Math.min(offset + limit, total), pages = Math.max(1, Math.ceil(total / limit)), cur = Math.floor(offset / limit) + 1;
  const pager = (
    <nav className="tools" aria-label="Pagination">
      <span>{from}–{to} of {total}</span>
      <button onClick={() => setOffset(0)} disabled={offset === 0}>« First</button>
      <button onClick={() => setOffset(Math.max(0, offset - limit))} disabled={offset === 0}>‹ Prev</button>
      <span>Page {cur} / {pages}</span>
      <button onClick={() => setOffset(offset + limit)} disabled={offset + limit >= total}>Next ›</button>
      <button onClick={() => setOffset((pages - 1) * limit)} disabled={offset + limit >= total}>Last »</button>
      <label>Per page <select value={limit} onChange={(e) => { setOffset(0); setLimit(Number(e.target.value)); }}>{PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
    </nav>);
  return (
    <main>
      <h1>Analyzed jobs</h1>
      <div className="tools"><div className="mut">Profile: {profiles.find((p) => p.id === activeProfileId)?.name ?? 'No active profile'} · {page ? `${page.all} analyzed · ${page.applied} applied · scored against this profile` : 'Loading…'}</div><button onClick={() => setProfilePromptOpen(true)}>Switch profile</button></div>
      {profilePromptOpen && <div className="profile-overlay" role="dialog" aria-modal="true" aria-labelledby="profile-dialog-title">
        <section className="profile-dialog"><h2 id="profile-dialog-title">Choose a profile</h2><p>Jobs, match scores and application notes will use the selected profile.</p>
          {profiles.map((p) => <button className={p.id === activeProfileId ? 'pri' : ''} key={p.id} onClick={() => void chooseProfile(p.id)}>{p.name}{p.id === activeProfileId ? ' · Current' : ''}</button>)}
          {!addingProfile ? <button type="button" onClick={() => setAddingProfile(true)}>+ Add profile</button> : <div className="new-profile-form">
            <h3>New profile</h3><label>Profile name<input value={newProfileName} onChange={(e) => setNewProfileName(e.target.value)} /></label>
            <label>CV (PDF)<input type="file" accept="application/pdf" onChange={(e) => setNewProfilePdf(e.target.files?.[0] ?? null)} /></label>
            <div className="tools"><button className="pri" disabled={profileBusy} onClick={() => void createProfileFromCv()}>{profileBusy ? 'Creating…' : 'Create profile'}</button><button disabled={profileBusy} onClick={() => setAddingProfile(false)}>Cancel</button></div>
          </div>}
        </section>
      </div>}
      {err && <div className="alert" role="alert">{err}</div>}
      <SourcesPanel onProgress={load} />
      {page && <Dashboard page={page} />}

      <section className="manual-job-panel">
        <div className="tools"><button className="pri" aria-expanded={addJobOpen} onClick={() => setAddJobOpen((v) => !v)}>{addJobOpen ? 'Cancel' : '+ Add a job'}</button><span className="mut">Add a job manually to your list</span></div>
        {addJobOpen && <form className="manual-job-form" onSubmit={(e) => void createJob(e)}>
          <label>Title<input required maxLength={300} value={newJob.title} onChange={(e) => setNewJob((x) => ({ ...x, title: e.target.value }))} /></label>
          <label>Company<input required maxLength={200} value={newJob.company} onChange={(e) => setNewJob((x) => ({ ...x, company: e.target.value }))} /></label>
          <label className="wide">Description<textarea required maxLength={20000} rows={5} value={newJob.description} onChange={(e) => setNewJob((x) => ({ ...x, description: e.target.value }))} /></label>
          <label>Salary<input maxLength={200} placeholder="e.g. €70,000 / year" value={newJob.salary} onChange={(e) => setNewJob((x) => ({ ...x, salary: e.target.value }))} /></label>
          <label>Status<select value={newJob.stage} onChange={(e) => setNewJob((x) => ({ ...x, stage: e.target.value as AppStage | '' }))}><option value="">Not applied</option>{APP_STAGES.map((st) => <option key={st} value={st}>{STAGE_LABEL[st]}</option>)}</select></label>
          <div className="manual-job-actions"><button className="pri" disabled={addJobBusy}>{addJobBusy ? 'Saving…' : 'Save job'}</button></div>
        </form>}
      </section>

      {page && <section className="review-panel">
        <button className="review-toggle" aria-expanded={reviewOpen} onClick={() => setReviewOpen((v) => !v)}>
          <span>{reviewOpen ? '▾' : '▸'} Ongoing applications</span>
          <span className="mut">{allRows.filter((r) => r.applied).length} applications</span>
        </button>
        {reviewOpen && <div className="review-content">
          {APP_STAGES.filter((stage) => stage !== 'rejected').map((stage) => {
            const stageRows = allRows.filter((r) => r.applied && r.stage === stage);
            return <section className="review-stage" key={stage}>
              <h2>{STAGE_LABEL[stage]} <span className="mut">({stageRows.length})</span></h2>
              {stageRows.length === 0 ? <div className="mut">No jobs in this status.</div> : stageRows.map((r) => <article className="review-job" key={r.jobId}>
                <div className="review-job-head"><a className="title" href={openUrl(r)} target="_blank" rel="noopener noreferrer">{r.job.metadata.title}</a><span>{r.job.metadata.company ?? '—'}</span><span className="mut">Updated {fmtDate(r.stageAt ?? null)}</span><button onClick={() => setOpen((s) => new Set(s).add(r.jobId))}>Details</button></div>
                {(r.comments ?? []).length > 0 && <ol className="comments">{r.comments!.map((c, i) => <li key={c.id ?? `${c.at}-${i}`}>
                  {editingComments[c.id] ? <div className="comment-edit"><textarea aria-label="Edit comment" maxLength={2000} value={editDrafts[c.id] ?? ''} onChange={(e) => setEditDrafts((x) => ({ ...x, [c.id]: e.target.value }))} /><div><button className="pri" disabled={!editDrafts[c.id]?.trim()} onClick={() => void saveComment(r, c.id)}>Save</button><button onClick={() => setEditingComments((x) => { const n = { ...x }; delete n[c.id]; return n; })}>Cancel</button></div></div> : <><span>{c.text}</span><time className="mut">{fmtDate(c.at)}{c.editedAt ? ' · edited' : ''}</time><div className="comment-actions"><button onClick={() => { setEditingComments((x) => ({ ...x, [c.id]: '1' })); setEditDrafts((x) => ({ ...x, [c.id]: c.text })); }}>Edit</button><button onClick={() => void removeComment(r, c.id)}>Delete</button></div></>}
                </li>)}</ol>}
                <form className="comment-form" onSubmit={(e) => { e.preventDefault(); void addComment(r); }}>
                  <input aria-label={`Comment for ${r.job.metadata.title}`} placeholder="Add a note about this application…" maxLength={2000} value={commentDrafts[r.jobId] ?? ''} onChange={(e) => setCommentDrafts((x) => ({ ...x, [r.jobId]: e.target.value }))} />
                  <button className="pri" disabled={!commentDrafts[r.jobId]?.trim()}>Add comment</button>
                </form>
              </article>)}
            </section>;
          })}
        </div>}
      </section>}

      <section className="bar" aria-label="Filters">
        <label className="wide">Search<input type="search" placeholder="title, company, skill, location…" value={f.q} onChange={(e) => set('q', e.target.value)} /></label>
        <label>Application<select value={f.applied} onChange={(e) => set('applied', e.target.value as Filters['applied'])}><option value="all">All</option><option value="not-applied">Not applied</option><option value="applied">Applied</option>{APP_STAGES.map((st) => <option key={st} value={st}>{STAGE_LABEL[st]}</option>)}</select></label>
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
        <span>{total} of {page?.all ?? 0} match</span>
        <button onClick={exportAll} disabled={exporting || !page?.all}>{exporting ? 'Exporting…' : 'Export all jobs to Excel'}</button>
        <button onClick={() => { setOffset(0); setF(DEFAULT_FILTERS); }}>Reset filters</button><button onClick={load}>Refresh</button>
      </div>

      {page && page.all === 0 && !err ? <div className="empty">No analyzed jobs yet. Open a job on LinkedIn, Greenhouse or Lever and press Analyze (and make sure your profile is saved).</div> : (
        <table>
          <thead><tr>
            <th>{sortBtn('score', 'Score')}</th><th>{sortBtn('title', 'Job')}</th><th>{sortBtn('company', 'Company')}</th><th>Location</th><th>Work</th><th>Level</th><th>Salary</th>
            <th>Source</th><th>{sortBtn('recent', 'Analyzed')}</th><th>Applied</th><th>Flags</th><th aria-label="Details" />
          </tr></thead>
          <tbody>
            {(rows ?? []).map((r) => {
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
                    <td><label><input type="checkbox" checked={r.applied} onChange={() => toggleApplied(r)} aria-label={`Applied to ${r.job.metadata.title}`} /> <span className={r.applied ? 'applied' : 'mut'}>{r.stage ? STAGE_LABEL[r.stage] : r.applied ? 'Applied' : 'Not applied'}</span></label>
                      {r.applied && <div className="mut">{fmtDate(r.appliedAt)}</div>}
                      {r.applied && <div><select value={r.stage ?? ''} aria-label={`Application status: ${r.job.metadata.title}`} onChange={(e) => changeStage(r, (e.target.value || null) as AppStage | null)}><option value="">Status: —</option>{APP_STAGES.map((st) => <option key={st} value={st}>{STAGE_LABEL[st]}</option>)}</select>{r.stage && <span className="mut"> {fmtDate(r.stageAt ?? null)}</span>}</div>}
                      {r.applied && <div><textarea rows={2} placeholder="Optional note for the message…" aria-label={`Note for the recruiter message: ${r.job.metadata.title}`} value={notes[r.jobId] ?? ''} onChange={(e) => setNotes((n) => ({ ...n, [r.jobId]: e.target.value }))} style={{ width: '22em' }} /><div><button disabled={msgs[r.jobId]?.busy} onClick={() => genMsg(r)}>{msgs[r.jobId]?.busy ? 'Writing…' : msgText(r) ? 'Regenerate message' : 'Recruiter message'}</button></div></div>}
                      {r.applied && <PrepButton r={r} onDone={() => { load(); setOpen((o) => new Set(o).add(r.jobId)); }} />}
                      {msgs[r.jobId]?.error && <div className="alert" role="alert">{msgs[r.jobId]?.error}</div>}
                      {msgText(r) && <div><textarea readOnly rows={12} value={msgText(r)} aria-label={`Recruiter message: ${r.job.metadata.title}`} style={{ width: '22em' }} /><div><button onClick={() => void navigator.clipboard.writeText(msgText(r) ?? '')}>Copy</button></div></div>}</td>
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
      {page && total > 0 && pager}
    </main>);
}

/** Summary tiles (counts over all analyzed jobs, independent of filters) and applications per day. */
function Dashboard({ page }: { page: JobsPage }) {
  const daily = page.daily ?? [], max = Math.max(1, ...daily.map((d) => d.count));
  const today = daily[daily.length - 1]?.count ?? 0, week = daily.slice(-7).reduce((n, d) => n + d.count, 0);
  const tiles: [string, number][] = [['Total jobs', page.all], ['Applied', page.applied], ...APP_STAGES.map((st): [string, number] => [STAGE_LABEL[st], page.stages?.[st] ?? 0]), ['Applied today', today], ['Last 7 days', week]];
  return (
    <section aria-label="Dashboard">
      <div className="dash">{tiles.map(([label, n]) => <div className="tile" key={label}><b>{n}</b><span>{label}</span></div>)}</div>
      <div className="daily"><h2>Applications per day (last {daily.length} days)</h2>
        <div className="bars" role="img" aria-label={`Applications per day: ${daily.map((d) => `${d.day} ${d.count}`).join(', ')}`}>
          {daily.map((d) => <div key={d.day} className={d.count ? '' : 'zero'} title={`${d.day}: ${d.count}`}>{d.count > 0 && <span>{d.count}</span>}<i style={{ height: `${(d.count / max) * 70}%` }} /></div>)}
        </div>
        <div className="tools mut" style={{ justifyContent: 'space-between' }}><span>{daily[0]?.day}</span><span>{daily[daily.length - 1]?.day}</span></div>
      </div>
    </section>);
}

/** Builds the interview-preparation PDF (company research + Q&A) in the Get-Ready folder. Also runs automatically when a job becomes "Invited". */
function PrepButton({ r, onDone }: { r: AnalyzedRow; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const g = r.interviewGuide;
  const running = busy || g?.state === 'running';
  useEffect(() => { if (g?.state !== 'running') return; const t = setInterval(onDone, 5000); return () => clearInterval(t); }, [g?.state]);
  const run = async () => {
    const who = window.prompt('Who will interview you? (title)', 'Recruiter'); if (who === null) return;
    setBusy(true); try { await send({ kind: 'interviewGuide', key: r.jobId, interviewer: who.trim() || 'Recruiter' }); } finally { setBusy(false); onDone(); }
  };
  return (
    <div>
      <button disabled={running} onClick={run}>{running ? 'Preparing PDF…' : g?.state === 'done' ? 'Regenerate interview PDF' : 'Interview PDF'}</button>
      {g?.state === 'done' && !running && <span className="mut"> saved: {g.file}</span>}
      {g?.state === 'error' && !running && <div className="alert" role="alert">{g.message}</div>}
    </div>
  );
}

/** The saved interview preparation, shown as its own block inside the row's Details. */
function PrepSection({ prep }: { prep: InterviewPrep }) {
  const list = (a: string[]) => <ul>{a.map((x, i) => <li key={i}>{x}</li>)}</ul>;
  return (
    <div className="prep" style={{ gridColumn: '1 / -1', borderTop: '1px solid var(--bd)', paddingTop: 8 }}>
      <h4>Prep</h4>
      <div className="grid">
        <div><h4>What to pay attention to</h4>{list(prep.attentionPoints)}</div>
        <div><h4>How to prepare</h4>{list(prep.preparationTips)}</div>
        <div><h4>Keywords</h4><div>{prep.keywords.map((k, i) => <span key={i} className="chip ok">{k}</span>)}</div>
          <button style={{ marginTop: 6 }} onClick={() => void navigator.clipboard.writeText(prepText(prep))}>Copy</button></div>
      </div>
    </div>
  );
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
      <div><h4>Matched</h4>{chips(res.matchedRequirements, 'ok')}<h4>Partial</h4>{chips(res.partialMatches, 'part')}<h4>Missing</h4>{chips(res.missingRequirements, 'gap')}<h4>Insufficient information</h4>{chips(res.insufficientInfo, '')}{res.improvements?.length ? <><h4>Improvements (soft skills)</h4>{chips(res.improvements, 'part')}</> : null}</div>
      <div><h4>Strengths</h4>{list(res.strengths)}<h4>Concerns</h4>{list(res.concerns)}<h4>Responsibilities</h4>{list(j.responsibilities)}</div>
      <div><h4>Must have</h4>{list(j.requirements.mustHave.map((x) => `${x.text}${x.explicit ? '' : ' (inferred)'}`))}<h4>Nice to have</h4>{list(j.requirements.niceToHave.map((x) => `${x.text}${x.explicit ? '' : ' (inferred)'}`))}
        <h4>Languages</h4>{list(j.requirements.languages.map((l) => `${l.language}${l.level ? ` (${l.level})` : ''}${l.required ? '' : ' – optional'}`))}
        <h4>Experience</h4>{list(j.requirements.experience.map((e) => `${e.area}: ${e.minYears ?? '?'}${e.maxYears ? `–${e.maxYears}` : '+'} years`))}</div>
      {r.interviewPrep && <PrepSection prep={r.interviewPrep} />}
    </div>);
}

/** Job sources: "Fetch today's jobs" scans all of them one after the other; each can also be scanned on its own or switched to the daily scan. */
function SourcesPanel({ onProgress }: { onProgress: () => void }) {
  const [src, setSrc] = useState<SourceInfo[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const refresh = useCallback(() => send<SourceInfo[]>({ kind: 'listSources' }).then(setSrc, (e) => setErr(String(e.message ?? e))), []);
  const running = src.some((s) => s.run?.state === 'running');
  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => { if (!running) return; const t = setInterval(() => { void refresh(); onProgress(); }, 4000); return () => clearInterval(t); }, [running, refresh, onProgress]);
  const run = async (ids?: string[]) => { try { await send({ kind: 'runSources', ids }); setTimeout(refresh, 400); } catch (e) { setErr(String((e as Error).message)); } };
  const status = (s: SourceInfo) => {
    const r = s.run; if (!r) return 'never scanned';
    if (r.state === 'running') return `scanning… read ${r.collected}/${r.total || '?'} of ${r.found} found`;
    if (r.state === 'error') return `failed: ${r.message}`;
    return `${fmtDate(r.finishedAt)} · ${r.found} found · ${r.queued} queued for analysis${r.message ? ` · ${r.message}` : ''}`;
  };
  return (
    <section aria-label="Job sources" style={{ margin: '12px 0' }}>
      <div className="tools">
        <button disabled={running || src.length === 0} onClick={() => run()}>{running ? 'Scanning sources…' : "Fetch today's jobs"}</button>
        <span className="mut">{src.length ? `${src.length} source(s) · found jobs are read and analyzed in the background; they appear in the list below as they finish` : 'No sources defined yet. Ask to add one (it needs a results URL and a scrape flow).'}</span>
      </div>
      {err && <div className="alert" role="alert">{err}</div>}
      {src.length > 0 && <table>
        <thead><tr><th>Source</th><th>Last scan</th><th>Daily</th><th aria-label="Actions" /></tr></thead>
        <tbody>{src.map((s) => (
          <tr key={s.id}>
            <td><a href={s.url} target="_blank" rel="noopener noreferrer">{s.name}</a></td>
            <td className={s.run?.state === 'error' ? 'alert' : 'mut'}>{status(s)}</td>
            <td><input type="checkbox" checked={s.daily} aria-label={`Scan ${s.name} daily`} onChange={(e) => { void send({ kind: 'setSourceDaily', id: s.id, daily: e.target.checked }).then(refresh); }} /></td>
            <td><button disabled={running} onClick={() => run([s.id])}>Scan</button></td>
          </tr>))}</tbody>
      </table>}
    </section>
  );
}
