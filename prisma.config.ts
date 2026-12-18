import 'dotenv/config';
import { defineConfig } from 'prisma/config';

const localUrl = new URL('postgresql://postgres@127.0.0.1:5432/vsla_ms_api');
localUrl.hostname = process.env.DB_HOST || '127.0.0.1';
localUrl.port = process.env.DB_PORT || '5432';
localUrl.username = process.env.DB_USER || 'postgres';
localUrl.password = process.env.DB_PASS || '';
localUrl.pathname = `/${process.env.DB_NAME || 'vsla_ms_api'}`;
localUrl.searchParams.set('sslmode', process.env.PGSSL === 'true' ? 'require' : 'disable');

export default defineConfig({
  schema: 'prisma/schema.prisma',
  datasource: { url: process.env.DATABASE_URL || localUrl.toString() }
});
