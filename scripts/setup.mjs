// Registers the Native Messaging host for the installed Chromium-based browsers (macOS).
// Usage: npm run setup [-- --browser chrome|arc|chromium|brave|all] [--claude /path] [--codex /path] [--uninstall]
import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DIST, HOST_NAME, INSTALL_DIR, ROOT, browserTargets, extensionId, hostManifest } from './lib.mjs';

const argv = process.argv.slice(2);
const opt = (n) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : null; };
const which = (n) => { try { return execFileSync('/usr/bin/which', [n], { encoding: 'utf8', env: { ...process.env, PATH: `${process.env.PATH}:${process.env.HOME}/.local/bin:/opt/homebrew/bin:/usr/local/bin` } }).trim(); } catch { return null; } };

if (process.platform !== 'darwin') { console.error('setup currently targets macOS only (see README for Linux/Windows notes).'); process.exit(1); }
if (Number(process.versions.node.split('.')[0]) < 20) { console.error('Node >= 20 required.'); process.exit(1); }

const want = opt('browser') ?? 'all';
const targets = browserTargets().filter((b) => (want === 'all' ? existsSync(b.app) : b.id === want));
if (argv.includes('--uninstall')) {
  for (const b of browserTargets()) rmSync(path.join(b.dir, `${HOST_NAME}.json`), { force: true });
  console.log('Removed native host manifests.'); process.exit(0);
}
if (!existsSync(path.join(DIST, 'host/host.mjs')) || !existsSync(path.join(DIST, 'extension/manifest.json'))) {
  console.log('Building first…'); execFileSync(process.execPath, [path.join(ROOT, 'scripts/build.mjs')], { stdio: 'inherit' });
}
const hostDir = INSTALL_DIR;
mkdirSync(hostDir, { recursive: true });
copyFileSync(path.join(DIST, 'host/host.mjs'), path.join(hostDir, 'host.mjs'));
const wrapper = path.join(hostDir, 'host.sh');
writeFileSync(wrapper, `#!/bin/sh\nexec "${process.execPath}" "${path.join(hostDir, 'host.mjs')}"\n`); chmodSync(wrapper, 0o755);

const claudePath = opt('claude') ?? which('claude'); const codexPath = opt('codex') ?? which('codex');
// Browsers launch the host with a bare environment, and the host runs claude with --setting-sources "" (so ~/.claude/settings.json
// is not read). Capture the NON-SECRET provider routing settings (Bedrock/Vertex flags, profile, region, model aliases) now.
const SAFE_ENV = /^(CLAUDE_CODE_USE_(BEDROCK|VERTEX|FOUNDRY)|AWS_(PROFILE|REGION|DEFAULT_REGION)|CLOUD_ML_REGION|ANTHROPIC_(DEFAULT_\w+_MODEL|MODEL|SMALL_FAST_MODEL|BASE_URL|VERTEX_PROJECT_ID))$/;
let settingsEnv = {};
try { settingsEnv = JSON.parse(readFileSync(path.join(os.homedir(), '.claude/settings.json'), 'utf8')).env ?? {}; } catch { /* none */ }
const captured = {};
for (const [k, v] of Object.entries({ ...settingsEnv, ...process.env })) if (SAFE_ENV.test(k) && typeof v === 'string') captured[k] = v;
const cfg = { ...(claudePath ? { claudePath } : {}), ...(codexPath ? { codexPath } : {}), env: captured };
writeFileSync(path.join(hostDir, 'config.json'), JSON.stringify(cfg, null, 2) + '\n');

const id = extensionId();
if (!targets.length) { console.error(`No matching browser found (looked for: ${browserTargets().map((b) => b.name).join(', ')}).`); process.exit(1); }
for (const b of targets) {
  mkdirSync(b.dir, { recursive: true });
  const file = path.join(b.dir, `${HOST_NAME}.json`);
  writeFileSync(file, JSON.stringify(hostManifest(wrapper, id), null, 2) + '\n');
  console.log(`✔ ${b.name}: ${file}`);
}
console.log(`\nExtension ID (fixed via manifest key): ${id}`);
console.log(`Captured provider env: ${Object.keys(captured).join(', ') || '(none)'}`);
console.log(`Claude CLI: ${claudePath ?? 'NOT FOUND'}   Codex CLI: ${codexPath ?? 'not found'}`);
console.log(`\nNext: open chrome://extensions (or arc://extensions) → Developer mode → Load unpacked → ${path.join(DIST, 'extension')}`);
console.log('Then fully restart the browser once if it was running, and run: npm run doctor');
