# JobMatch Local

A Chrome/Arc extension that scores job postings against **your** profile — using the Claude Code or
Codex CLI **already installed and logged in on your machine**. No backend, no API keys, no telemetry.

```
page DOM → content script → service worker → Native Messaging → local Node host → claude / codex CLI
```

* Badges on job cards (listing pages) and a collapsible side panel (detail pages), rendered in Shadow DOM.
* The **score is computed by deterministic code** from structured evidence (`src/shared/matching.ts`);
  the AI only normalizes the posting and assesses requirements. Unknown ≠ gap, hard constraints cap the score.
* Everything is cached locally (IndexedDB + `chrome.storage.local`).

> **Privacy:** job text and the structured profile are passed to your chosen AI CLI, which sends them to
> that provider's cloud model. Your résumé PDF is parsed to text locally; the text is only sent to the CLI
> when you press *Parse with <provider>*. Nothing else leaves your machine. You must acknowledge this in settings before any analysis runs.

## Requirements
macOS (Linux/Windows host registration not implemented), Node ≥ 20, Chrome or Arc (Chromium-based),
and at least one logged-in CLI: `claude` (Claude Code) and/or `codex`.

## Install
```bash
npm install
npm run setup      # builds if needed, writes native-host manifests for installed Chrome/Arc, detects CLIs
npm run build
```
1. Open `chrome://extensions` (Arc: `arc://extensions`), enable **Developer mode**, **Load unpacked** → `dist/extension`.
2. The extension ID is fixed by the `key` in `extension/manifest.json`: `ngjajafkimkmcogfiocbafenglhnfabc`
   (so the host manifest's `allowed_origins` stays valid across reloads/machines).
3. **Fully quit and reopen the browser once** after the first `npm run setup` (browsers read host manifests at launch of the connection, a restart avoids stale "host not found").
4. `npm run doctor` — checks build, per-browser registration, host handshake and CLI discovery.
5. Open the extension's **Options** (right-click toolbar icon → Options): acknowledge privacy, pick the provider,
   upload your résumé PDF (or fill the form), review, **Save profile**.

`npm run setup -- --browser arc|chrome|chromium|brave`, `--claude /path/to/claude`, `--codex /path/to/codex`, `--uninstall`.

## Using it
* **Every https site**: the content script runs on all https pages and frames (so job boards like Ashby, company career pages and embedded application iframes work without per-site setup). It stays inert unless the page looks like a job posting / listing / application form: nothing is sent anywhere, no UI is injected, and the rescan rate backs off on ordinary pages. You can switch it off in Settings (*Extension enabled on job sites*).
* Site adapters: LinkedIn, Greenhouse, Lever, plus a generic adapter (JSON-LD `JobPosting`, microdata, conservative semantic fallback; Ashby board links; full description taken from the DOM when JSON-LD only carries a teaser).
* Listing cards show `Not Analyzed` until content is available; **no score is shown until a real analysis exists**. Listing-only cards show a *preliminary* state; open the job (or the split-view detail) to analyze.
* Detail panel: **Analyze / Reanalyze**, category breakdown, matched / partial / missing / insufficient requirements, hard constraints, explanation, structured job data.
* Settings: auto-analyze (`off` | `visible` detail), concurrency (1–4), min-score dimming (never hides/reorders), category weights (defaults 35/20/20/15/10).

## Tailored CV & cover letter (PDF)
Settings → **Documents**: paste your base CV (or load text from a PDF locally), optional extra facts the CV does not state, your fixed cover-letter template and your own rules.
On an analyzed job, the panel has **Improve CV** and **Improve cover letter**. They write, per job, into `~/Documents/Compatibl/<company>-<title>-<id>/`:
`cv.pdf`, `cv.md`, `cv-changes.md` (every edit, with the ones to double-check flagged) and `cover-letter.pdf`, `cover-letter.md`.
* Truthfulness rules are fixed in the prompt: no technology/tool/certification/employer/number is ever added unless it is in your CV or notes; soft skills may be added; the CV is only **extended** (nothing is deleted or shortened, order is kept); partial matches are worked into the CV; hard requirements you do not cover are listed as *not claimed*.
* The look is a fixed template (one-page Letter, serif name, section rules) rendered to PDF by a Chromium-family browser already on your machine (Chrome, Edge, Chromium, Brave, Arc) in headless mode; the PDF shrinks to fit one page when possible. Host `config.json` keys: `outputDir` (absolute), `browserPath` (absolute). Env overrides: `JOBMATCH_OUTPUT_DIR`, `JOBMATCH_BROWSER_PATH`.
* Your CV is sent to your AI CLI only when you press one of these buttons (privacy acknowledgement required).

## Application form assistant
On job application forms (also inside iframes such as embedded Greenhouse forms) every open-ended question gets a **Fill this field** control (plus the judgment fields: work authorization, notice period, salary), with an optional **hint** ("use my Metavest experience"). Answers come from your **answer bank** (Settings → Application forms; inserted word for word) or, if nothing matches, an AI draft written only from your CV, notes and applicant details. Names, e-mail, phone and demographic/sensitive fields are never touched, dropdown (Yes/No) questions are skipped, nothing is ever submitted, and every fill has **Undo**. Generated text is filtered for meta-talk ("based on the provided CV…"). *Draft common answers from my CV* seeds the bank.

## Per-job flags
In the job panel and on the analyzed jobs page: **Requires a language I don't speak** (detected from the posting's required languages vs. your profile; tick/untick to override, reset to automatic) and **NotCompatibl** (manual). Either one acts like a hard constraint when a result is shown (score capped at 39; label *Blocked* / *Not compatible*); both are filterable and never change the stored analysis.

## Analyzed jobs page & application status
`chrome-extension://<id>/jobs.html` (link in Options and in the job panel: **All analyzed jobs**; clicking the toolbar icon on a non-web page also opens it).
Lists every analyzed job (current profile), most recently analyzed first (sortable by score/title/company), with all extracted and scored properties
(expand **Details**), filters (search, applied / not applied, min score, match label, work model, source, company, country, city, seniority,
employment type, hard-constraint violations, analyzed within), and an **Applied** checkbox. Clicking a title opens the application page
(or the job page). Application status is stored locally and also available in the panel (**Mark as applied**) and as ✓ on badges.

## Scripts
| | |
|---|---|
| `npm run build` / `build:ext` / `build:host` | esbuild → `dist/extension`, `dist/host` |
| `npm run dev` | rebuild on change (reload the extension in `chrome://extensions`) |
| `npm run setup` | register native host, write `dist/host/config.json` with CLI paths |
| `npm run doctor` / `npm run providers` | diagnostics / provider discovery only |
| `npm test` | unit + integration with a mock CLI (no paid calls) |
| `npm run test:integration` | opt-in, **real** CLI (`JOBMATCH_INTEGRATION=1`, `PROVIDER=claude|codex`, `MODEL=haiku`) |
| `npm run test:e2e` | real Chromium (Playwright) + built extension + built host + mock CLI |
| `npm run typecheck` | tsc |

## Troubleshooting
| Symptom | Fix |
|---|---|
| "Native host not reachable / Specified native messaging host not found" | `npm run setup`, fully restart the browser, `npm run doctor`. Extension ID must be `ngjajafkimkmcogfiocbafenglhnfabc`. |
| Arc | Arc keeps host manifests in `~/Library/Application Support/Arc/User Data/NativeMessagingHosts/` (setup writes there). Arc's unpacked-extension loading UI differs slightly (`arc://extensions`). |
| `AUTH_REQUIRED` | Run `claude` (or `codex login`) in a terminal and sign in; the extension never handles credentials. |
| CLI not found | `npm run setup -- --claude /abs/path`, or edit `dist/host/config.json` / env `JOBMATCH_CLAUDE_PATH`. |
| `TIMEOUT` | Host timeout defaults to 120 s (`timeoutMs` in `dist/host/config.json`). |
| Detail panel missing on LinkedIn | LinkedIn markup changes often; adapters use data-attributes/hrefs with fallbacks, but selectors may need updating (`src/content/adapters/linkedin.ts`). |

## Security model
* Host runs only the fixed providers `claude`/`codex`; executable paths come from host env/config, **never from the extension**.
* `spawn` with an argv array, no shell; job/résumé text goes **only via stdin**, wrapped as untrusted data.
* Claude: `--tools ""` (no tools), no MCP/settings/slash commands, no session persistence, empty temp cwd. Codex: `--sandbox read-only`, ephemeral, empty temp cwd.
* Every model output is validated with strict zod schemas (extra fields rejected); invalid → `INVALID_OUTPUT`.
* Native host `allowed_origins` is the single extension ID; content scripts may only call analyze/lookup/flag/tailor/form-answer style requests (profile, settings, CV/documents, answer bank and cache need an extension page).
* The content script has access to every https page (needed for arbitrary career sites and embedded forms); it only reads page content when a job posting or application form is detected, and only sends it to your local AI CLI when you analyze, tailor or fill.
* Rendering uses DOM APIs/text nodes only (no `innerHTML` with page/model data).
* No analytics, no remote calls from the extension. Logs never contain résumé/job text.

## Layout
`src/shared` contracts + matching · `src/background` service worker (queue, cache, native client) ·
`src/content` adapters, controller, Shadow-DOM UI · `src/options` React settings + local PDF parsing ·
`src/host` Node native host + providers · `scripts` build/setup/doctor · `test` unit, fixtures, e2e · `docs/ARCHITECTURE.md`.

## Known limitations (honest status)
* **Codex provider is implemented from documentation but has never been run** (Codex CLI isn't installed on the dev machine). Flags are isolated in `src/host/providers/codex.ts` (`buildCodexArgs`), marked UNVERIFIED.
* **Claude provider is verified** against Claude Code 2.1.329 (real calls through the host, incl. a prompt-injection posting).
* Site adapters were developed against **hand-written fixtures**, not live pages; LinkedIn/Greenhouse/Lever DOM drift is likely and not validated live (logins/anti-bot are deliberately out of scope).
* Chrome/Arc: automated browser tests run in Playwright's Chromium. Loading in your real Chrome/Arc, and Arc native messaging, are **not automatically verified** — follow the install steps and run `npm run doctor`.
* Gemini CLI is not implemented; add a provider in `src/host/providers/` (interface in `types.ts`).
* Linux/Windows native-host registration is not implemented.
* The form assistant was exercised live on Greenhouse (embedded iframe) and Ashby application pages; other ATS layouts may need label/field tweaks. Select/radio/checkbox questions are not filled.
* Generated CVs add content, so they can exceed one page; the layout shrinks to a floor and the panel warns when it spills over. The default model (`haiku`) is fast but works partial requirements into the CV less thoroughly than a stronger model.
* Résumé PDF upload → pdf.js worker → `parseResume` is covered by the Playwright E2E (tiny generated PDF, mock CLI); real-world multi-column résumés are untested.
