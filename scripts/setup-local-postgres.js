import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { postgresConfig } from '../server/db-config.js';

if (process.env.DATABASE_URL) throw new Error('DATABASE_URL is set; this local setup command refuses to change a remote database.');
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const starter = path.join(projectRoot, 'scripts', 'start-local-postgres.js');
const start = spawnSync(process.execPath, [starter], { stdio: 'inherit' });
if (start.status !== 0) throw new Error('Could not start the local PostgreSQL server.');

const databaseName = process.env.DB_NAME || 'vsla_ms_api';
if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(databaseName)) throw new Error('DB_NAME must be a simple PostgreSQL database name.');
const { Client, Pool } = pg;
const maintenance = new Client({ ...postgresConfig(), database: 'postgres' });
await maintenance.connect();
try {
  const exists = await maintenance.query('SELECT 1 FROM pg_database WHERE datname=$1', [databaseName]);
  if (!exists.rowCount) {
    const safeName = `"${databaseName.replaceAll('"', '""')}"`;
    await maintenance.query(`CREATE DATABASE ${safeName}`);
  }
} finally { await maintenance.end(); }

const schema = await readFile(path.join(projectRoot, 'database', 'schema.postgres.sql'), 'utf8');
const pool = new Pool(postgresConfig());
try {
  await pool.query(schema);
  console.log(`Local PostgreSQL schema is ready in ${databaseName}.`);
} finally { await pool.end(); }
