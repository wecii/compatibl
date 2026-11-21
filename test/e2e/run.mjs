// Real-browser E2E: Playwright Chromium + built extension + built native host + mock CLI (no paid AI calls).
// Verifies: detection → native host → mock provider → validated result → persisted → rendered; no duplicates; cache reuse.
import { chromium } from 'playwright';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { DIST, HOST_NAME, ROOT, extensionId, hostManifest } from '../../scripts/lib.mjs';

const tmp = mkdtempSync(path.join(os.tmpdir(), 'jobmatch-e2e-'));
const userData = path.join(tmp, 'profile');
const argvLog = path.join(tmp, 'argv.log');
const nm = path.join(userData, 'NativeMessagingHosts');
mkdirSync(nm, { recursive: true });
const wrapper = path.join(tmp, 'host.sh');
writeFileSync(wrapper, `#!/bin/sh\nJOBMATCH_CLAUDE_PATH="${path.join(ROOT, 'test/mock-cli.mjs')}" MOCK_ARGV_LOG="${argvLog}" exec "${process.execPath}" "${path.join(DIST, "host/host.mjs")}" 2>>"${path.join(tmp, "host.err")}"\n`);
chmodSync(wrapper, 0o755); chmodSync(path.join(ROOT, 'test/mock-cli.mjs'), 0o755);
const id = extensionId();
writeFileSync(path.join(nm, `${HOST_NAME}.json`), JSON.stringify(hostManifest(wrapper, id)));
const invocations = () => (existsSync(argvLog) ? readFileSync(argvLog, 'utf8').split('\n').filter(Boolean).length : 0);

const fx = (p) => readFileSync(path.join(ROOT, 'test/fixtures', p), 'utf8');
const ext = path.join(DIST, 'extension');
const ctx = await chromium.launchPersistentContext(userData, {
  channel: 'chromium', headless: true, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});
let failed = false;
const step = async (name, f) => { try { await f(); console.log(`  ✔ ${name}`); } catch (e) { failed = true; console.log(`  ✘ ${name}\n    ${e.message.split('\n')[0]}`); } };
try {
  await ctx.route('https://www.linkedin.com/**', (r) => r.fulfill({ contentType: 'text/html', body: fx('linkedin/listing.html') }));
  await ctx.route('https://boards.greenhouse.io/**', (r) => r.fulfill({ contentType: 'text/html', body: fx('greenhouse/detail.html') }));
  await ctx.route('https://boards.greenhouse.io/hooli', (r) => r.fulfill({ contentType: 'text/html', body: fx('greenhouse/listing.html') }));
  let sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker', { timeout: 15000 }));
  assert.equal(new URL(sw.url()).host, id, 'extension ID should equal the fixed manifest-key ID');
  console.log(`extension loaded: ${id}`);

  await step('options page reaches native host (ping) and discovers provider', async () => {
    const r = await sw.evaluate(async () => {
      const ping = await chrome.runtime.sendMessage({ kind: 'pingHost' }).catch((e) => ({ err: String(e) }));
      return ping;
    }).catch(() => null);
    // sendMessage from the SW to itself doesn't loop back; use the options page instead:
    const page = await ctx.newPage(); await page.goto(`chrome-extension://${id}/options.html`);
    const resp = await page.evaluate(() => chrome.runtime.sendMessage({ kind: 'pingHost' }));
    assert.ok(resp.ok, JSON.stringify(resp)); assert.equal(resp.data.type, 'pong');
    const disc = await page.evaluate(() => chrome.runtime.sendMessage({ kind: 'discoverProviders' }));
    assert.ok(disc.ok && disc.data.some((p) => p.id === 'claude' && p.available), JSON.stringify(disc));
    // seed profile + acknowledge privacy through the real message API
    const save = await page.evaluate(() => chrome.runtime.sendMessage({ kind: 'saveProfile', profile: { currentRole: 'Senior Software Engineer', yearsExperience: 8, seniority: 'senior', skills: ['TypeScript', 'Go', 'PostgreSQL', 'React'], languages: [{ language: 'English', level: 'C2' }], preferredWorkModels: ['hybrid', 'remote'] } }));
    assert.ok(save.ok, JSON.stringify(save));
    const s = await page.evaluate(() => chrome.runtime.sendMessage({ kind: 'saveSettings', settings: { acknowledgedPrivacy: true, provider: 'claude' } }));
    assert.ok(s.ok);
    await page.close();
  });

  await step('options: PDF upload → local pdf.js extraction (worker) → host parseResume → draft profile', async () => {
    const text = 'Jane Doe Senior Software Engineer. Skills: TypeScript, Kubernetes, PostgreSQL, Go. 8 years of experience.';
    const stream = `BT /F1 12 Tf 20 100 Td (${text}) Tj ET`;
    const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 900 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>', `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
    let out = '%PDF-1.4\n'; const offs = [];
    objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
    const xref = out.length;
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
    const opt = await ctx.newPage(); const errs = []; opt.on('pageerror', (e) => errs.push(e.message)); opt.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
    await opt.goto(`chrome-extension://${id}/options.html`);
    await opt.locator('#pdf').setInputFiles({ name: 'cv.pdf', mimeType: 'application/pdf', buffer: Buffer.from(out) });
    await opt.waitForFunction(() => !document.querySelector('button.primary')?.disabled, null, { timeout: 30000 }).catch((e) => { throw new Error(`${e.message} ${errs.join(' | ')}`); });
    const dump = (await opt.locator('body').innerText()) + (await opt.locator('input,textarea').evaluateAll((els) => els.map((e) => e.value).join(' ')));
    assert.match(dump, /TypeScript/);
    assert.equal(invocations(), 1, 'parseResume used the CLI once');
    await opt.close();
  });

  const page = await ctx.newPage();
  const url = 'https://www.linkedin.com/jobs/search/?currentJobId=3801234567';
  await step('listing: badges injected next to every card, none fabricated', async () => {
    await page.goto(url);
    await page.waitForSelector('[data-jm-badge]');
    assert.equal(await page.locator('[data-jm-badge]').count(), 3);
    for (const t of await page.locator('[data-jm-badge] .badge').allTextContents()) assert.match(t, /Not Analyzed/);
    assert.equal(await page.locator('[data-jm-panel]').count(), 1);
  });
  await step('analyze via panel → host → mock CLI → validated result rendered in panel and card badge', async () => {
    await page.locator('[data-jm-panel] .btn.pri').click();
    await page.locator('[data-jm-panel] .num').waitFor({ timeout: 30000 });
    const score = Number(await page.locator('[data-jm-panel] .num').textContent());
    assert.ok(score >= 0 && score <= 100, `score ${score}`);
    await page.waitForFunction(() => /^\s*\d+%\s*$/.test(document.querySelector('[data-jm-badge="linkedin:3801234567"]')?.shadowRoot?.querySelector('.badge')?.textContent ?? ''), null, { timeout: 5000 });
    assert.equal(invocations(), 3, 'resume parse + one normalize + one match CLI call');
    // listing: compact score at the LEFT (first child) of the card; detail: full score chip right after the title
    const left = await page.evaluate(() => { const b = document.querySelector('[data-jm-badge="linkedin:3801234567"]'); return b.parentElement.firstElementChild === b; });
    assert.ok(left, 'card badge is the first child of its card');
    const tb = await page.evaluate(() => { const t = document.querySelector('[data-jm-title-badge]'); return t && { prev: t.previousElementSibling?.tagName, text: t.shadowRoot.querySelector('.badge').textContent }; });
    assert.ok(tb && /\d+% — /.test(tb.text), JSON.stringify(tb));
  });
  await step('"Show conversation": prompt sent, raw response and total tokens are visible', async () => {
    await page.locator('[data-jm-panel] button:has-text("Show conversation")').click();
    const txt = await page.locator('[data-jm-panel] .body').innerText();
    assert.match(txt, /Total tokens: 3,\d{3}/, JSON.stringify(txt.slice(0, 500))); // 2 calls x (1200+300+50+10)
    assert.match(txt, /≈ \$0\.0024/);
    await page.locator('[data-jm-panel] summary:has-text("Sent to the model")').first().click();
    const pre = await page.locator('[data-jm-panel] pre.pre').first().innerText();
    assert.match(pre, /TASK: normalizeJob/);
    await page.locator('[data-jm-panel] button:has-text("Hide conversation")').click();
  });
  await step('badge popover opens with details', async () => {
    await page.locator('[data-jm-badge="linkedin:3801234567"] .badge').click();
    await page.locator('[data-jm-badge="linkedin:3801234567"] .pop').waitFor();
  });
  await step('reload reuses cached result — no new CLI calls, no duplicates', async () => {
    await page.reload(); await page.waitForSelector('[data-jm-badge]');
    await page.waitForFunction(() => /^\s*\d+%\s*$/.test(document.querySelector('[data-jm-badge="linkedin:3801234567"]')?.shadowRoot?.querySelector('.badge')?.textContent ?? ''), null, { timeout: 10000 });
    assert.equal(invocations(), 3);
    // left list: previously analyzed job of this listing page is listed right after reload (from cache)
    await page.locator('[data-jm-list] .tab').click();
    await page.locator('[data-jm-list] .item').first().waitFor({ timeout: 5000 });
    assert.equal(await page.locator('[data-jm-list] .item').count(), 1);
    assert.match(await page.locator('[data-jm-list] .item').first().innerText(), /^\d+%/);
    assert.equal(await page.locator('[data-jm-list]').count(), 1);
    assert.equal(await page.locator('[data-jm-badge]').count(), 3);
    assert.equal(await page.locator('[data-jm-panel]').count(), 1);
  });
  await step('panel: "Mark as applied" persists; badge shows ✓', async () => {
    await page.locator('[data-jm-panel] button:has-text("Mark as applied")').click();
    await page.locator('[data-jm-panel] button:has-text("Applied ✓ (undo)")').waitFor({ timeout: 5000 });
    await page.waitForFunction(() => /✓/.test(document.querySelector('[data-jm-badge="linkedin:3801234567"]')?.shadowRoot?.textContent ?? ''), null, { timeout: 5000 });
  });
  await step('"Analyzed jobs" page: lists job with all details, applied status, filters, apply link', async () => {
    const jp = await ctx.newPage();
    await jp.goto(`chrome-extension://${id}/jobs.html`);
    await jp.locator('tr.row').first().waitFor({ timeout: 10000 });
    assert.equal(await jp.locator('tr.row').count(), 1);
    const row = await jp.locator('tr.row').first().innerText();
    assert.match(row, /\d+%/); assert.match(row, /Applied/);
    assert.match(await jp.locator('tr.row a.title').first().getAttribute('href'), /linkedin\.com\/jobs\/view\/3801234567/);
    await jp.locator('tr.row button:has-text("Details")').click();
    assert.match(await jp.locator('tr.detail').innerText(), /breakdown[\s\S]*must have/i);
    // filters
    await jp.selectOption('label:has-text("Application") select', 'not-applied');
    assert.equal(await jp.locator('tr.row').count(), 0);
    await jp.selectOption('label:has-text("Application") select', 'applied');
    assert.equal(await jp.locator('tr.row').count(), 1);
    await jp.fill('input[type=search]', 'zzz-nothing');
    assert.equal(await jp.locator('tr.row').count(), 0);
    await jp.fill('input[type=search]', '');
    // toggle back from the page, then verify the content script panel sees it after reload
    await jp.selectOption('label:has-text("Application") select', 'all');
    await jp.locator('tr.row input[type=checkbox]').uncheck();
    await jp.waitForTimeout(300);
    await jp.reload(); await jp.locator('tr.row').first().waitFor();
    assert.match(await jp.locator('tr.row').first().innerText(), /Not applied/);
    await jp.close();
  });
  await step('SPA navigation (pushState) away and back leaves no duplicates', async () => {
    await page.evaluate(() => { history.pushState({}, '', '/jobs/search/?currentJobId=3809876543'); });
    await page.waitForTimeout(800);
    assert.equal(await page.locator('[data-jm-badge]').count(), 3);
    assert.equal(await page.locator('[data-jm-panel]').count(), 1);
    await page.evaluate(() => { history.pushState({}, '', '/jobs/search/?currentJobId=3801234567'); });
    await page.waitForTimeout(800);
    assert.equal(await page.locator('[data-jm-badge]').count(), 3);
    assert.equal(await page.locator('[data-jm-panel]').count(), 1);
  });
  await step('detail page (Greenhouse) analyzes and shows panel', async () => {
    const gh = await ctx.newPage();
    await gh.goto('https://boards.greenhouse.io/hooli/jobs/4001');
    await gh.waitForSelector('[data-jm-panel]', { state: 'attached', timeout: 10000 });
    await gh.locator('[data-jm-panel] .btn.pri').click();
    await gh.locator('[data-jm-panel] .num').waitFor({ timeout: 30000 });
    assert.equal(await gh.locator('[data-jm-panel]').count(), 1);
    await gh.close();
  });
  await step('"Analyze all": collects every job text (same-origin fetch), analyzes in parallel through host+mock CLI, list shows all', async () => {
    const before = invocations();
    const gl = await ctx.newPage();
    await gl.goto('https://boards.greenhouse.io/hooli');
    await gl.waitForSelector('[data-jm-list]', { state: 'attached' });
    await gl.locator('[data-jm-list] .tab').click();
    await gl.locator('[data-jm-list] .btn:has-text("Analyze all (3)")').click();
    await gl.locator('[data-jm-list] .btn:has-text("Click again")').click();
    await gl.waitForFunction(() => document.querySelector('[data-jm-list]').shadowRoot.querySelectorAll('.item').length === 3, null, { timeout: 60000 });
    assert.equal(invocations() - before, 6, '3 normalize + 3 match calls');
    const texts = await gl.locator('[data-jm-badge] .badge').allTextContents(); assert.equal(texts.length, 3, JSON.stringify(texts)); for (const t of texts) assert.match(t, /\d+%|Not enough info/, JSON.stringify(texts)); /* the tiny fixture posting legitimately yields "not enough info" (no fabricated score) */
    await gl.close();
  });
  await step('profile change invalidates scores (re-match only, normalized job reused)', async () => {
    const before = invocations();
    const opt = await ctx.newPage(); await opt.goto(`chrome-extension://${id}/options.html`);
    await opt.evaluate(() => chrome.runtime.sendMessage({ kind: 'saveProfile', profile: { currentRole: 'Engineer', yearsExperience: 8, skills: ['Java', 'AWS'] } }));
    await opt.close();
    await page.goto(url); await page.waitForSelector('[data-jm-badge]');
    await page.waitForTimeout(500);
    assert.match((await page.locator('[data-jm-badge="linkedin:3801234567"] .badge').textContent()) ?? '', /Not Analyzed/);
    await page.locator('[data-jm-panel] .btn.pri').click();
    await page.locator('[data-jm-panel] .num').waitFor({ timeout: 30000 });
    assert.equal(invocations() - before, 1, 'only analyzeMatch should run; normalized job reused');
  });
} finally {
  await ctx.close();
}
if (failed) console.log('host stderr:', existsSync(path.join(tmp,'host.err')) ? readFileSync(path.join(tmp,'host.err'),'utf8').slice(0,1500) : '(none; host never started)');
console.log(failed ? '\nE2E FAILED' : '\nE2E PASSED');
process.exit(failed ? 1 : 0);
