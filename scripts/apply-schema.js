import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { postgresConfig } from '../server/db-config.js';

const { Pool } = pg;
const pool = new Pool(postgresConfig());

try {
  const schema = await readFile(new URL('../database/schema.postgres.sql', import.meta.url), 'utf8');
  await pool.query(schema);
  console.log('PostgreSQL schema is ready.');
} finally {
  await pool.end();
}
