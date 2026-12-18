import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pgCtl = path.join(projectRoot, '.local-postgres', 'pgsql', 'bin', 'pg_ctl.exe');
const data = path.join(projectRoot, '.local-postgres-data');
if (!existsSync(pgCtl) || !existsSync(path.join(data, 'PG_VERSION'))) {
  console.log('Local PostgreSQL is not configured.');
  process.exit(0);
}
const stopped = spawnSync(pgCtl, ['-D', data, '-m', 'fast', '-w', 'stop'], { stdio: 'inherit' });
if (stopped.status !== 0) throw new Error('Could not stop local PostgreSQL.');
console.log('Local PostgreSQL stopped.');
