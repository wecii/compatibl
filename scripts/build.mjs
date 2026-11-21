import { build, context } from 'esbuild';
import { chmodSync, copyFileSync, cpSync, mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { DIST, ROOT } from './lib.mjs';

const args = new Set(process.argv.slice(2));
const watch = args.has('--watch');
const only = args.has('--ext') ? 'ext' : args.has('--host') ? 'host' : 'all';
const EXT = path.join(DIST, 'extension');
const HOST = path.join(DIST, 'host');
const common = { bundle: true, sourcemap: false, logLevel: 'info', target: 'chrome116', legalComments: 'none' };

const jobs = [];
if (only !== 'host') {
  mkdirSync(EXT, { recursive: true });
  copyFileSync(path.join(ROOT, 'extension/manifest.json'), path.join(EXT, 'manifest.json'));
  copyFileSync(path.join(ROOT, 'src/options/options.html'), path.join(EXT, 'options.html'));
  copyFileSync(path.join(ROOT, 'src/jobs/jobs.html'), path.join(EXT, 'jobs.html'));
  copyFileSync(path.join(ROOT, 'node_modules/pdfjs-dist/build/pdf.worker.min.mjs'), path.join(EXT, 'pdf.worker.mjs'));
  jobs.push(
    { ...common, entryPoints: [path.join(ROOT, 'src/background/index.ts')], outfile: path.join(EXT, 'background.js'), format: 'esm' },
    { ...common, entryPoints: [path.join(ROOT, 'src/content/index.ts')], outfile: path.join(EXT, 'content.js'), format: 'iife' },
    { ...common, entryPoints: [path.join(ROOT, 'src/options/index.tsx')], outfile: path.join(EXT, 'options.js'), format: 'iife', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"' } },
    { ...common, entryPoints: [path.join(ROOT, 'src/jobs/index.tsx')], outfile: path.join(EXT, 'jobs.js'), format: 'iife', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"' } },
  );
}
if (only !== 'ext') {
  mkdirSync(HOST, { recursive: true });
  jobs.push({
    bundle: true, logLevel: 'info', platform: 'node', target: 'node20', format: 'esm', entryPoints: [path.join(ROOT, 'src/host/main.ts')], outfile: path.join(HOST, 'host.mjs'),
    banner: { js: "import {createRequire as __cr} from 'node:module'; const require = __cr(import.meta.url);" },
  });
}
if (watch) {
  for (const j of jobs) await (await context(j)).watch();
  console.log('watching… (reload the extension in chrome://extensions after changes)');
} else {
  for (const j of jobs) await build(j);
  if (only !== 'ext') {
    // wrapper uses an absolute node path so the browser's minimal PATH doesn't matter; `npm run setup` rewrites it.
    const wrapper = path.join(HOST, 'host.sh');
    if (!existsSync(wrapper)) writeFileSync(wrapper, `#!/bin/sh\nexec "${process.execPath}" "${path.join(HOST, 'host.mjs')}"\n`);
    chmodSync(wrapper, 0o755);
  }
  console.log('Build complete →', path.relative(ROOT, DIST));
}
