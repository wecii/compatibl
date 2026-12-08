# Compatibl Local

> A local-first browser extension for matching jobs to your profile and managing your applications.

| | |
|---|---|
| Version | 0.2.0 |
| License | Not specified |
| Platform | macOS · Chrome, Arc, Chromium browsers |
| AI providers | Claude Code CLI and Codex CLI |

Compatibl analyzes job postings against your profile, helps tailor your CV and cover letter, assists with application forms, and supports application tracking and interview preparation. AI runs through a CLI installed and signed in on your computer; there is no Compatibl backend, API key requirement, or telemetry.

```text
Job page → browser extension → Native Messaging → local Node host → Claude / Codex CLI
```

## Features

- **Job matching:** LinkedIn, Greenhouse, Lever, Ashby, and other HTTPS job pages. Deterministic scoring uses structured job evidence; unknown requirements are not treated as gaps.
- **Application workflow:** Save analyzed jobs, track application status, organize recruiter messages and interview preparation, and filter or sort your job list.
- **Tailored documents:** Generate per-job CV and cover letter PDFs and Markdown files. The CV is extended without deleting or reordering existing content; review flagged edits.
- **Form assistant:** Draft answers from your answer bank or profile. It skips sensitive fields, never submits forms, and supports undo.
- **Job flags:** Mark language requirements or jobs as not compatible; flags can act as hard constraints in displayed scores.
- **Local storage:** Profiles, job data, and documents stay on your device. Job or résumé text is sent to your chosen provider only when you request an AI action.

## Requirements

- macOS, Node.js 20 or newer, and Chrome, Arc, or another Chromium browser.
- At least one installed and signed-in CLI: `claude` (Claude Code) or `codex`.

Native host setup for Linux and Windows is not implemented.

## Install

```bash
git clone https://github.com/wecii/compatibl.git
cd compatibl
npm install
npm run setup
npm run build
```

1. Open `chrome://extensions` (or `arc://extensions`), enable **Developer mode**, and choose **Load unpacked** → `dist/extension`.
2. Fully quit and reopen the browser after the first setup so it can find the native host.
3. Run `npm run doctor` to check the build, host registration, and CLI discovery.
4. Open the extension’s Options, acknowledge the privacy notice, choose a provider, add your profile or résumé, and save.

The extension ID is fixed in `extension/manifest.json` to keep native messaging registration stable. For browser selection or custom CLI paths, run `npm run setup -- --help`.

## Use

On a detected job page, analyze the posting from the side panel. The analyzed jobs page is available from Options, the panel, or the toolbar icon on a non-web page. Use it to review matches, update application status, and open job-specific document or interview tools.

Settings include provider selection, analysis concurrency, score weights, document templates, application answer bank, and job-site detection controls. Generated documents are saved under `~/Documents/Compatibl/` by default. Set `JOBMATCH_OUTPUT_DIR` or `JOBMATCH_BROWSER_PATH` to customize output or PDF rendering.

## Commands

| Command | Purpose |
|---|---|
| `npm run build` | Build extension and native host into `dist/` |
| `npm run setup` | Register native host and detect CLI providers |
| `npm run doctor` | Diagnose build, registration, and CLI setup |
| `npm run providers` | List available providers |
| `npm test` | Run unit tests with a mock CLI |
| `npm run test:e2e` | Run browser end-to-end tests |
| `npm run typecheck` | Run TypeScript checks |

## Privacy and security

The extension has access to HTTPS pages so it can identify job postings and forms. It stays inactive on unrelated pages. When you request analysis, tailoring, or an answer draft, relevant job or profile text is sent through your selected CLI to its AI provider. Résumé PDFs are parsed locally; résumé text is sent only when you request an AI action. Review the privacy notice in Settings before use.

The native host invokes only the configured Claude or Codex CLI, without a shell. Model output is schema-validated, page content is rendered as text, and the extension does not submit forms or make analytics calls.

## Limitations

- The Codex provider and several live job-site layouts have less validation than Claude and fixture-based tests; site markup may change.
- Linux and Windows native host registration is not available.
- Form filling skips dropdown, radio, and checkbox questions. Generated PDFs can exceed one page, and multi-column résumés may parse imperfectly.

See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for implementation details.
