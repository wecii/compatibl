// Diagnoses installation: build output, host registration per browser, native handshake, provider discovery.
import { accessSync, constants, existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { DIST, HOST_NAME, INSTALL_DIR, browserTargets, extensionId, hostRoundTrip } from './lib.mjs';

const providersOnly = process.argv.includes('--providers');
const ok = (m) => console.log(`  ✔ ${m}`); const bad = (m) => { console.log(`  ✘ ${m}`); failed = true; }; const info = (m) => console.log(`  • ${m}`);
let failed = false;
const wrapper = path.join(INSTALL_DIR, 'host.sh');

if (!providersOnly) {
  console.log('Build'); 
  existsSync(path.join(DIST, 'extension/manifest.json')) ? ok('dist/extension present') : bad('dist/extension missing → npm run build');
  existsSync(path.join(DIST, 'host/host.mjs')) ? ok('dist/host/host.mjs present') : bad('dist/host missing → npm run build');
  const id = extensionId(); info(`expected extension ID: ${id}`);
  console.log('Native host registration');
  for (const b of browserTargets()) {
    if (!existsSync(b.app)) { info(`${b.name}: not installed`); continue; }
    const f = path.join(b.dir, `${HOST_NAME}.json`);
    if (!existsSync(f)) { bad(`${b.name}: not registered → npm run setup`); continue; }
    try {
      const m = JSON.parse(readFileSync(f, 'utf8'));
      accessSync(m.path, constants.X_OK);
      if (m.path !== wrapper) bad(`${b.name}: manifest points to ${m.path}, expected ${wrapper} → npm run setup`);
      if (/\/(Documents|Desktop|Downloads)\//.test(m.path)) bad(`${b.name}: host lives in a macOS-protected folder; the browser may be unable to run it → npm run setup`);
      m.allowed_origins?.includes(`chrome-extension://${id}/`) ? ok(`${b.name}: registered (${f})`) : bad(`${b.name}: allowed_origins does not include ${id} → npm run setup`);
    } catch (e) { bad(`${b.name}: manifest unusable (${e.message}) → npm run setup`); }
  }
  console.log('  note: the browser must be fully restarted after first registration.');
}
console.log('Host handshake + providers');
try {
  const [pong, disc] = await hostRoundTrip(wrapper, [{ v: 1, id: 'd1', type: 'ping' }, { v: 1, id: 'd2', type: 'discover' }]);
  pong.ok ? ok(`host responds (node ${pong.data.node}, host ${pong.data.hostVersion})`) : bad(`ping failed: ${JSON.stringify(pong.error)}`);
  for (const p of disc.data?.providers ?? []) (p.available ? ok : (m) => info(m))(`${p.id}: ${p.available ? `${p.path} (${p.version ?? 'version unknown'})` : `not found${p.detail ? ` – ${p.detail}` : ''}`}`);
  if (!(disc.data?.providers ?? []).some((p) => p.available)) bad('no AI CLI available: install Claude Code or Codex CLI and log in');
} catch (e) { bad(`cannot run host: ${e.message} → npm run build && npm run setup`); }
console.log(failed ? '\nProblems found.' : '\nAll good.');
process.exit(failed ? 1 : 0);
