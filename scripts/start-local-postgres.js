import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bin = path.join(projectRoot, '.local-postgres', 'pgsql', 'bin');
const data = path.join(projectRoot, '.local-postgres-data');
const log = path.join(projectRoot, '.local-postgres', 'postgres.log');
const pgCtl = path.join(bin, 'pg_ctl.exe');

if (!existsSync(pgCtl)) throw new Error('Local PostgreSQL binaries are missing; run the PostgreSQL setup first.');
if (!existsSync(path.join(data, 'PG_VERSION'))) throw new Error('The PostgreSQL data directory has not been initialized.');

const current = spawnSync(pgCtl, ['status', '-D', data], { stdio: 'ignore' });
if (current.status === 0) {
  console.log('Local PostgreSQL is already running on 127.0.0.1:5432.');
  process.exit(0);
}
const started = spawnSync(pgCtl, ['-D', data, '-l', log, '-o', '-h 127.0.0.1 -p 5432', '-w', 'start'], { stdio: 'inherit' });
if (started.status !== 0) throw new Error(`Could not start local PostgreSQL. Check ${log}.`);
console.log('Local PostgreSQL is running on 127.0.0.1:5432.');
