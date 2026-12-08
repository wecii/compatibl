import { execFile } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { SavedFiles } from '../shared/protocol';
import type { CvChange, InterviewGuideAI, NormalizedJob, TailoredCoverLetterAI, TailoredCvAI } from '../shared/schemas';
import { HostError } from './common';
import { childEnv, type HostConfig } from './config';

/** Base folder for generated documents: env override → config.json `outputDir` → ~/Documents/Compatibl. Never taken from a request. */
export function outputRoot(env: NodeJS.ProcessEnv, cfg: HostConfig): string {
  const c = env.JOBMATCH_OUTPUT_DIR || cfg.outputDir;
  if (c && path.isAbsolute(c)) return c;
  return path.join(homedir(), 'Documents', 'Compatibl');
}

const slug = (s: string | null | undefined, max: number) =>
  (s ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, max);

/** One folder per job: `<company>-<title>-<id>` (ASCII only, no separators from the job data survive). */
export function jobFolderName(job: NormalizedJob): string {
  const parts = [slug(job.metadata.company, 30), slug(job.metadata.title, 40), slug(job.id, 24)].filter(Boolean);
  return parts.join('-') || 'job';
}

// ---------------- HTML templates (look of the user's own CV / letter) ----------------
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Safe inline markdown: everything is escaped first; only http(s) links are produced. */
function inline(raw: string): string {
  let s = esc(raw);
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2">$1</a>');
  s = s.replace(/(^|[\s(|])((?:https?:\/\/|www\.)[^\s<)|]+[^\s<).,;|])/g, (_m, p, u: string) => `${p}<a href="${u.startsWith('www.') ? `https://${u}` : u}">${u}</a>`);
  s = s.replace(/(^|[\s(|])((?:[\w-]+\.)?linkedin\.com\/[^\s<)|]+)/g, (_m, p, u: string) => `${p}<a href="https://${u}">${u}</a>`);
  s = s.replace(/(^|[\s(|])([\w.+-]+@[\w-]+\.[\w.-]+)/g, '$1<a href="mailto:$2">$2</a>');
  return s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*(?!\s)([^*]+?)\*(?!\*)/g, '$1<em>$2</em>');
}

const SANS = `Aptos, "Segoe UI", "Helvetica Neue", Helvetica, Arial, sans-serif`;
const SERIF = `"Baskerville Old Face", Baskerville, "Libre Baskerville", Georgia, serif`;
const page = (title: string, css: string, body: string) => `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${css}</style></head><body>\n${body}\n</body></html>\n`;

const CV_CSS = `@page{size:Letter;margin:0.42in 0.5in 0.4in 0.5in}
*{box-sizing:border-box}body{margin:0;font:8.6pt/1.34 ${SANS};color:#111;-webkit-print-color-adjust:exact}
a{color:#111;text-decoration:underline}
header{border-bottom:1.2px solid #111;padding-bottom:7px;margin-bottom:9px}
h1{font:700 19pt/1.1 ${SERIF};letter-spacing:.01em;margin:0 0 5px}
header p{margin:1px 0}
h2{font:700 9.6pt/1.2 ${SANS};text-transform:uppercase;margin:11px 0 4px}
.role{display:flex;justify-content:space-between;gap:12px;margin:5px 0 1px;font-size:9.2pt}.role .d{white-space:nowrap}
p{margin:2px 0;text-align:justify}
ul{margin:1px 0 2px;padding-left:34px}li{margin:1.5px 0;text-align:justify}
section.indent>p,section.indent>.item{margin-left:22px}
h2,.role{break-after:avoid}li,.role{break-inside:avoid}`;

/**
 * Renders the CV markdown grammar produced by the tailoring prompt into a one-page layout that mirrors the user's own CV:
 *  `# Name` · header lines until the first `##` · `## SECTION` · `### Title | Company || Dates` · `- bullet` · `**Label:** text` · paragraphs.
 */
export function cvToHtml(md: string, title: string, scale = 1): string {
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  const head: string[] = []; const secs: string[] = []; let name = '';
  let cur: string[] | null = null; let list = false; let seenRole = false; let curIndent = false;
  const closeList = () => { if (list) { cur?.push('</ul>'); list = false; } };
  const closeSec = () => { closeList(); if (cur) { secs.push(`<section${curIndent ? ' class="indent"' : ''}>\n${cur.join('\n')}\n</section>`); cur = null; } };
  for (const raw of lines) {
    const line = raw.trimEnd(); const t = line.trim();
    const h1 = /^#\s+(.*)$/.exec(t); const h2 = /^##\s+(.*)$/.exec(t); const h3 = /^###\s+(.*)$/.exec(t); const li = /^[-*•]\s+(.*)$/.exec(t);
    if (h1 && !name) { name = h1[1]; continue; }
    if (h2) { closeSec(); curIndent = seenRole; cur = [`<h2>${inline(h2[1])}</h2>`]; continue; }
    if (!t) { closeList(); continue; }
    if (!cur) { head.push(`<p>${inline(t)}</p>`); continue; }
    if (h3) {
      closeList(); seenRole = true;
      const [left, dates] = h3[1].split('||').map((x) => x.trim());
      const [role, ...rest] = (left ?? '').split('|').map((x) => x.trim());
      cur.push(`<div class="role"><span><strong>${inline(role ?? '')}</strong>${rest.length ? ` | ${inline(rest.join(' | '))}` : ''}</span>${dates ? `<span class="d">${inline(dates)}</span>` : ''}</div>`);
    } else if (li) { if (!list) { cur.push('<ul>'); list = true; } cur.push(`<li>${inline(li[1])}</li>`); }
    else { closeList(); cur.push(`<p>${inline(t)}</p>`); }
  }
  closeSec();
  return page(title, `${CV_CSS}\nbody{zoom:${scale}}`, `<header>${name ? `<h1>${inline(name)}</h1>` : ''}${head.join('')}</header>\n${secs.join('\n')}`);
}

const LETTER_CSS = `@page{size:Letter;margin:0.95in 1in 0.9in 1in}
*{box-sizing:border-box}body{margin:0;font:10.6pt/1.5 ${SANS};color:#111}p{margin:0 0 11px}a{color:#111}`;
/** Letter: one paragraph per blank-line-separated block; single newlines inside a block (sign-off) stay as line breaks. */
export function letterToHtml(text: string, title: string, scale = 1): string {
  const paras = text.replace(/\r\n?/g, '\n').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  return page(title, `${LETTER_CSS}\nbody{zoom:${scale}}`, paras.map((p) => `<p>${p.split('\n').map((l) => inline(l.trim())).join('<br>')}</p>`).join('\n'));
}

// ---------------- PDF (headless Chromium-family browser already on the machine) ----------------
const MAC_BROWSERS = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/Applications/Chromium.app/Contents/MacOS/Chromium', '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser', '/Applications/Arc.app/Contents/MacOS/Arc'];
const OTHER_BROWSERS = ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'];

/** Browser for PDF rendering: env → config.json `browserPath` → common install locations. Never taken from a request. */
export function findBrowser(env: NodeJS.ProcessEnv, cfg: HostConfig): string | null {
  const ok = (p: string | undefined | null): p is string => { try { return !!p && path.isAbsolute(p) && existsSync(p) && statSync(p).isFile(); } catch { return false; } };
  for (const c of [env.JOBMATCH_BROWSER_PATH, cfg.browserPath, ...MAC_BROWSERS, ...OTHER_BROWSERS]) if (ok(c)) return c;
  return null;
}

/** Number of pages in a PDF (counts /Type /Page objects; good enough for Chromium's output). */
export function pdfPageCount(buf: Buffer): number { return (buf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length; }

async function htmlToPdf(browser: string, html: string, env: NodeJS.ProcessEnv): Promise<Buffer> {
  const tmp = await mkdtemp(path.join(tmpdir(), 'jm-pdf-'));
  try {
    const src = path.join(tmp, 'doc.html'); const out = path.join(tmp, 'doc.pdf');
    await writeFile(src, html, 'utf8');
    // Own throw-away profile so we never attach to (or disturb) the user's running browser.
    const args = ['--headless=new', '--disable-gpu', '--no-pdf-header-footer', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-component-update',
      '--disable-background-networking', '--disable-sync', '--disable-default-apps', '--disable-breakpad', `--user-data-dir=${path.join(tmp, 'profile')}`, `--print-to-pdf=${out}`, pathToFileURL(src).href];
    await new Promise<void>((res, rej) => execFile(browser, args, { timeout: 60_000, env: childEnv(env), shell: false }, (e) => (e && !existsSync(out) ? rej(e) : res())));
    return await readFile(out);
  } finally { await rm(tmp, { recursive: true, force: true }); }
}

// ---------------- change log ----------------
const CHANGE_LABEL: Record<CvChange['kind'], string> = {
  reworded: 'Reworded', 'keyword-aligned': 'Aligned to job wording', 'soft-skill-added': 'Soft skill added', reordered: 'Reordered', emphasized: 'Added / emphasized',
};
export function changesMarkdown(job: NormalizedJob, r: TailoredCvAI): string {
  const lines = [`# CV changes — ${job.metadata.title}${job.metadata.company ? ` @ ${job.metadata.company}` : ''}`, ''];
  const review = r.changes.filter((c) => c.needsReview);
  if (review.length) { lines.push('## Please verify (inference beyond the literal CV text)', ''); for (const c of review) lines.push(`- **${CHANGE_LABEL[c.kind]}**: ${c.after}${c.requirement ? ` _(for: ${c.requirement})_` : ''}`); lines.push(''); }
  lines.push('## All changes', '');
  for (const c of r.changes) lines.push(`- **${CHANGE_LABEL[c.kind]}**${c.requirement ? ` _(for: ${c.requirement})_` : ''}${c.before ? `\n  - before: ${c.before}` : ''}\n  - after: ${c.after}`);
  lines.push('', '## Not claimed (no support in your CV/notes)', '', ...(r.notClaimed.length ? r.notClaimed.map((x) => `- ${x}`) : ['- none']), '');
  return lines.join('\n');
}

// ---------------- writing ----------------
export interface WriteCtx { root: string; env: NodeJS.ProcessEnv; cfg: HostConfig }

/** Scales tried in order until the PDF fits `maxPages` (the fixed template mimics a one-page CV; fallback fonts can be wider than the original). */
const FIT_SCALES = [1, 0.97, 0.94, 0.91, 0.88, 0.85, 0.82, 0.8];

async function write(job: NormalizedJob, ctx: WriteCtx, files: Record<string, string>, pdf: { name: string; html: (scale: number) => string; maxPages: number }): Promise<SavedFiles> {
  const dir = path.join(ctx.root, jobFolderName(job));
  if (path.relative(ctx.root, dir).startsWith('..')) throw new HostError('INTERNAL', 'invalid output path'); // defence in depth; the slug cannot contain separators
  const saved: SavedFiles = { dir, files: [], pages: null, pdfError: null };
  try {
    await mkdir(dir, { recursive: true, mode: 0o700 });
    for (const [name, content] of Object.entries(files)) { const f = path.join(dir, name); await writeFile(f, content, { mode: 0o600 }); saved.files.push(f); }
  } catch (e) {
    throw new HostError('INTERNAL', `could not write documents to ${dir}: ${(e as NodeJS.ErrnoException).code ?? 'error'}. Set outputDir in the host config.json.`);
  }
  const browser = findBrowser(ctx.env, ctx.cfg);
  if (!browser) { saved.pdfError = 'No Chrome/Edge/Chromium found to render the PDF. Install one or set browserPath in the host config.json; the markdown files were still written.'; return saved; }
  try {
    let buf = await htmlToPdf(browser, pdf.html(1), ctx.env);
    for (const sc of FIT_SCALES.slice(1)) { if (pdfPageCount(buf) <= pdf.maxPages) break; buf = await htmlToPdf(browser, pdf.html(sc), ctx.env); }
    const f = path.join(dir, pdf.name); await writeFile(f, buf, { mode: 0o600 });
    saved.files.unshift(f); saved.pages = pdfPageCount(buf);
  } catch (e) { saved.pdfError = `PDF rendering failed (${(e as Error).message.split('\n')[0].slice(0, 160)}); the markdown files were still written.`; }
  return saved;
}

export const saveCv = (job: NormalizedJob, r: TailoredCvAI, ctx: WriteCtx) =>
  write(job, ctx, { 'cv.md': r.cvMarkdown, 'cv-changes.md': changesMarkdown(job, r) }, { name: 'cv.pdf', html: (sc) => cvToHtml(r.cvMarkdown, `CV — ${job.metadata.title}`, sc), maxPages: Infinity /* a longer CV just spans more pages; never shrink it */ });

export const saveCoverLetter = (job: NormalizedJob, r: TailoredCoverLetterAI, ctx: WriteCtx) =>
  write(job, ctx, { 'cover-letter.md': r.letter }, { name: 'cover-letter.pdf', html: (sc) => letterToHtml(r.letter, `Cover letter — ${job.metadata.title}`, sc), maxPages: 1 });

// ---------------- Interview preparation guide (PDF only) ----------------
const GUIDE_CSS = `@page{size:A4;margin:16mm 15mm 16mm 15mm}
*{box-sizing:border-box}body{margin:0;font:10pt/1.45 ${SANS};color:#1a1a1a;-webkit-print-color-adjust:exact}
h1{font:700 20pt/1.15 ${SERIF};margin:0 0 2px}.sub{color:#555;margin:0 0 14px;font-size:9pt}
h2{font:700 12.5pt/1.2 ${SANS};margin:20px 0 8px;padding-bottom:4px;border-bottom:1.5px solid #1a1a1a;break-after:avoid}
h3{font:700 9.5pt/1.2 ${SANS};text-transform:uppercase;letter-spacing:.04em;color:#444;margin:10px 0 3px;break-after:avoid}
p{margin:2px 0 6px}ul{margin:2px 0 6px;padding-left:18px}li{margin:2px 0}
.kv{margin:0 0 6px;break-inside:avoid}.kv b{display:block;font-size:8.5pt;text-transform:uppercase;letter-spacing:.04em;color:#555}
.note{background:#f6f6f2;border-left:3px solid #999;padding:6px 9px;font-size:9pt;color:#444;margin:8px 0;break-inside:avoid}
.qa{border:1px solid #bbb;border-radius:4px;margin:0 0 12px;break-inside:avoid;overflow:hidden}
.qa .q{background:#1a1a1a;color:#fff;padding:6px 10px;font-weight:700}
.qa .a{padding:7px 10px;font-family:${SERIF};font-size:10.2pt;line-height:1.5}
.qa .h{padding:6px 10px;background:#f1f3f6;border-top:1px dashed #aaa;font-size:9pt}.qa .h b{color:#245}
.qa .h ul{margin:2px 0 0}
table{border-collapse:collapse;width:100%;margin:2px 0 8px}td,th{border:1px solid #ccc;padding:5px 8px;text-align:left;vertical-align:top;font-size:9.3pt}
ul.src{font-size:8pt;color:#555;word-break:break-all}th{background:#eee}tr{break-inside:avoid}.top{font-weight:700}.min{white-space:nowrap;font-weight:700}`;

const ul = (xs: string[]) => (xs.length ? `<ul>${xs.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '');
const kv = (k: string, v: string) => (v.trim() ? `<div class="kv"><b>${esc(k)}</b>${esc(v)}</div>` : '');

export function guideToHtml(g: InterviewGuideAI, job: NormalizedJob): string {
  const b = g.briefing; const s = g.strategy;
  const company = g.company || job.metadata.company || 'Company';
  const body = `<h1>${esc(company)} — Interview Preparation</h1><p class="sub">${esc(job.metadata.title)}${job.metadata.company ? ` · ${esc(job.metadata.company)}` : ''} · ${new Date().toISOString().slice(0, 10)}</p>
<h2>1. Company &amp; Role Briefing</h2>
${kv('Company Overview', b.companyOverview)}${kv('Products & Services', b.productsServices)}${kv('Business Model', b.businessModel)}${kv('Team & Domain', b.teamDomain)}${kv('Role Overview', b.roleOverview)}${kv('Technology Stack', b.technologyStack)}${kv('Recent Developments', b.recentDevelopments)}${kv('Compensation', b.compensation)}
${b.verifyNote.trim() ? `<div class="note">${esc(b.verifyNote)}</div>` : ''}
<h2>2. Interview Strategy</h2>
${kv('Interview Type', s.interviewType)}${kv('Interviewer Profile', s.interviewerProfile)}${kv('Role Alignment', s.roleAlignment)}${kv('Main Message', s.mainMessage)}
<h3>Key Strengths</h3>${ul(s.keyStrengths)}<h3>Competitive Advantages</h3>${ul(s.competitiveAdvantages)}<h3>Potential Gaps</h3>${ul(s.potentialGaps)}<h3>Key Experiences</h3>${ul(s.keyExperiences)}
<h2>3. Interview Questions &amp; Answers</h2>
${g.questions.map((q, i) => `<div class="qa"><div class="q">${i + 1}. ${esc(q.question)}</div><div class="a"><b>Answer:</b> ${esc(q.answer)}</div><div class="h"><b>Hint</b>${ul(q.hint)}</div></div>`).join('\n')}
<h2>4. Behavioral &amp; Interviewer Assessment</h2>
${g.behavioral.estimated ? '<div class="note">Şirketin gerçek değerlendirme kriterleri bilinmiyor; aşağıdakiler tahminidir.</div>' : ''}
<table><tr><th>Trait</th><th>Verilecek mesaj</th></tr>${g.behavioral.traits.map((t) => `<tr><td>${esc(t.trait)}</td><td>${esc(t.message)}</td></tr>`).join('')}</table>
<h2>5. Questions to Ask the Interviewer</h2>
<ol>${g.questionsToAsk.map((q) => `<li class="${q.top ? 'top' : ''}">${esc(q.question)}${q.top ? ' ★' : ''}</li>`).join('')}</ol><p class="sub">★ = en önemli 3 soru</p>
<h2>6. Final Preparation Plan (60 dk)</h2>
<table><tr><th>Süre</th><th>Odak</th><th>Detay</th></tr>${g.plan.map((p) => `<tr><td class="min">${p.minutes} dk</td><td>${esc(p.focus)}</td><td>${esc(p.detail)}</td></tr>`).join('')}</table>
<h2>7. Final Recommendations</h2>${ul(g.recommendations)}
${g.sources.length ? `<h3>Kaynaklar</h3><ul class="src">${g.sources.filter((u) => /^https?:\/\//.test(u)).map((u) => `<li>${esc(u)}</li>`).join('')}</ul>` : ''}`;
  return page(`${company} Interview Preparation`, GUIDE_CSS, body);
}

/** `<Company>_Interview_Preparation.pdf` (ASCII, no separators from the company name survive). */
export function guideFileName(company: string): string {
  const c = company.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50);
  return `${c || 'Company'}_Interview_Preparation.pdf`;
}

/** Writes the guide PDF into `<root>/Get-Ready/` (overwrites the previous one for the same company). */
export async function saveInterviewGuide(g: InterviewGuideAI, job: NormalizedJob, ctx: WriteCtx): Promise<SavedFiles> {
  const dir = path.join(ctx.root, 'Get-Ready');
  const saved: SavedFiles = { dir, files: [], pages: null, pdfError: null };
  try { await mkdir(dir, { recursive: true, mode: 0o700 }); }
  catch (e) { throw new HostError('INTERNAL', `could not write documents to ${dir}: ${(e as NodeJS.ErrnoException).code ?? 'error'}. Set outputDir in the host config.json.`); }
  const browser = findBrowser(ctx.env, ctx.cfg);
  if (!browser) { saved.pdfError = 'No Chrome/Edge/Chromium found to render the PDF. Install one or set browserPath in the host config.json.'; return saved; }
  try {
    const buf = await htmlToPdf(browser, guideToHtml(g, job), ctx.env);
    const f = path.join(dir, guideFileName(g.company || job.metadata.company || ''));
    await writeFile(f, buf, { mode: 0o600 }); saved.files.push(f); saved.pages = pdfPageCount(buf);
  } catch (e) { saved.pdfError = `PDF rendering failed (${(e as Error).message.split('\n')[0].slice(0, 160)})`; }
  return saved;
}
