export function postgresConfig() {
  const connectionString = process.env.NEON_DATABASE_URL || process.env.DATABASE_URL || undefined;
  let ssl;
  if (process.env.PGSSL === 'true') {
    ssl = { rejectUnauthorized: process.env.PGSSL_REJECT_UNAUTHORIZED !== 'false' };
  } else if (connectionString) {
    const sslMode = new URL(connectionString).searchParams.get('sslmode');
    if (sslMode === 'require') ssl = { rejectUnauthorized: true };
    if (sslMode === 'no-verify') ssl = { rejectUnauthorized: false };
    if (sslMode === 'verify-ca' || sslMode === 'verify-full') ssl = { rejectUnauthorized: true };
  }
  return {
    ...(connectionString ? { connectionString } : {}),
    host: connectionString ? undefined : process.env.DB_HOST,
    port: connectionString ? undefined : Number(process.env.DB_PORT || 5432),
    database: connectionString ? undefined : process.env.DB_NAME,
    user: connectionString ? undefined : process.env.DB_USER,
    password: connectionString ? undefined : process.env.DB_PASS,
    ...(ssl ? { ssl } : {}),
    max: Number(process.env.DB_POOL_MAX || 10),
    connectionTimeoutMillis: 10000,
    idleTimeoutMillis: 30000
  };
}
