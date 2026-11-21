import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const HOST_NAME = 'com.jobmatch.local_host';
export const DIST = path.join(ROOT, 'dist');
/** Browsers launch the host with their own TCC privileges: ~/Documents, ~/Desktop, ~/Downloads may be unreadable. Install outside them. */
export const INSTALL_DIR = path.join(os.homedir(), 'Library/Application Support/JobMatchLocal/host');

/** Chromium extension ID derived from the manifest "key" (base64 DER public key). */
export function extensionIdFromKey(keyB64) {
  const hash = createHash('sha256').update(Buffer.from(keyB64, 'base64')).digest().subarray(0, 16);
  return [...hash].map((b) => String.fromCharCode(97 + (b >> 4)) + String.fromCharCode(97 + (b & 15))).join('');
}
export function manifestKey() { return JSON.parse(readFileSync(path.join(ROOT, 'extension/manifest.json'), 'utf8')).key; }
export function extensionId() { return extensionIdFromKey(manifestKey()); }

/** Browsers with their per-user NativeMessagingHosts directory on macOS (Chromium-based). */
export function browserTargets(home = os.homedir()) {
  const base = path.join(home, 'Library/Application Support');
  return [
    { id: 'chrome', name: 'Google Chrome', app: '/Applications/Google Chrome.app', dir: path.join(base, 'Google/Chrome/NativeMessagingHosts') },
    { id: 'arc', name: 'Arc', app: '/Applications/Arc.app', dir: path.join(base, 'Arc/User Data/NativeMessagingHosts') },
    { id: 'chromium', name: 'Chromium', app: '/Applications/Chromium.app', dir: path.join(base, 'Chromium/NativeMessagingHosts') },
    { id: 'brave', name: 'Brave', app: '/Applications/Brave Browser.app', dir: path.join(base, 'BraveSoftware/Brave-Browser/NativeMessagingHosts') },
  ];
}
export function hostManifest(wrapperPath, extId) {
  return { name: HOST_NAME, description: 'JobMatch Local native host (runs local AI CLIs)', path: wrapperPath, type: 'stdio', allowed_origins: [`chrome-extension://${extId}/`] };
}

import { spawn } from 'node:child_process';

/** Speak the native messaging protocol directly to the host wrapper (used by doctor/e2e). */
export function hostRoundTrip(wrapperPath, requests, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    const child = spawn(wrapperPath, [], { stdio: ['pipe', 'pipe', 'pipe'] });
    let buf = Buffer.alloc(0); const out = []; let err = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('host timed out')); }, timeoutMs);
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.stdout.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 4 && buf.length >= 4 + buf.readUInt32LE(0)) {
        const n = buf.readUInt32LE(0); const m = JSON.parse(buf.subarray(4, 4 + n).toString('utf8')); if (!m.event) out.push(m); buf = buf.subarray(4 + n);
      }
      if (out.length >= requests.length) { clearTimeout(timer); child.stdin.end(); child.kill(); resolve(out); }
    });
    child.on('exit', () => { clearTimeout(timer); if (out.length < requests.length) reject(new Error(`host exited early. stderr: ${err.slice(0, 500)}`)); });
    for (const r of requests) { const b = Buffer.from(JSON.stringify(r)); const h = Buffer.alloc(4); h.writeUInt32LE(b.length); child.stdin.write(Buffer.concat([h, b])); }
  });
}
