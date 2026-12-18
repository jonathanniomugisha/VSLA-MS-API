import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { postgresConfig } from './db-config.js';

const envKeys = [
  'NEON_DATABASE_URL',
  'DATABASE_URL',
  'DB_HOST',
  'DB_PORT',
  'DB_NAME',
  'DB_USER',
  'DB_PASS',
  'PGSSL',
  'PGSSL_REJECT_UNAUTHORIZED',
  'DB_POOL_MAX'
];
const originalEnv = new Map(envKeys.map(key => [key, process.env[key]]));

afterEach(() => {
  for (const [key, value] of originalEnv) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

function setEnv(values) {
  for (const key of envKeys) {
    if (Object.hasOwn(values, key)) process.env[key] = values[key];
    else delete process.env[key];
  }
}

test('NEON_DATABASE_URL takes precedence over a platform-provided DATABASE_URL', () => {
  const neonUrl = 'postgresql://neon.example/vsla?sslmode=require';
  setEnv({
    NEON_DATABASE_URL: neonUrl,
    DATABASE_URL: 'postgresql://addon.example/vsla',
    DB_POOL_MAX: '4'
  });

  const config = postgresConfig();

  assert.equal(config.connectionString, neonUrl);
  assert.equal(config.host, undefined);
  assert.equal(config.max, 4);
  assert.deepEqual(config.ssl, { rejectUnauthorized: true });
});

test('DATABASE_URL remains the connection string fallback with verified TLS', () => {
  const databaseUrl = 'postgresql://addon.example/vsla?sslmode=require';
  setEnv({ DATABASE_URL: databaseUrl });

  const config = postgresConfig();

  assert.equal(config.connectionString, databaseUrl);
  assert.deepEqual(config.ssl, { rejectUnauthorized: true });
});

test('unverified PostgreSQL TLS modes are rejected', () => {
  setEnv({ DATABASE_URL: 'postgresql://addon.example/vsla?sslmode=no-verify' });
  assert.throws(() => postgresConfig(), /sslmode=no-verify is not allowed/);

  setEnv({ PGSSL: 'true', PGSSL_REJECT_UNAUTHORIZED: 'false' });
  assert.throws(() => postgresConfig(), /Unverified PostgreSQL TLS is not allowed/);
});

test('individual PostgreSQL settings remain available without a connection string', () => {
  setEnv({
    DB_HOST: 'localhost',
    DB_PORT: '5433',
    DB_NAME: 'vsla',
    DB_USER: 'app',
    DB_PASS: 'secret'
  });

  const config = postgresConfig();

  assert.equal(config.host, 'localhost');
  assert.equal(config.port, 5433);
  assert.equal(config.database, 'vsla');
  assert.equal(config.user, 'app');
  assert.equal(config.password, 'secret');
});
