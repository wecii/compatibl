import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startHost } from './host';

const hostDir = path.dirname(fileURLToPath(import.meta.url));
startHost(process.stdin, process.stdout, { hostDir, log: (m) => process.stderr.write(`[jobmatch-host] ${m}\n`) })
  .then(() => setTimeout(() => process.exit(0), 100)); // let cancelled children get SIGTERM
