import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import mysql from 'mysql2/promise';
import pg from 'pg';
import { postgresConfig } from '../server/db-config.js';

const { Pool } = pg;
const tables = {
  vsla_groups: ['id','name','location','meeting_day','share_value','created_by','created_at'],
  users: ['id','full_name','email','phone','password_hash','role','group_id','status','created_at'],
  savings: ['id','group_id','member_id','amount','transaction_date','recorded_by','note','created_at'],
  loans: ['id','group_id','member_id','principal','interest_rate','purpose','status','requested_at','decision_by','decision_at'],
  repayments: ['id','loan_id','member_id','amount','paid_on','received_by','created_at'],
  repayment_requests: ['id','group_id','loan_id','member_id','amount','status','requested_by','requested_at','decision_by','decision_at','decision_note','recorded_by','recorded_at','repayment_id'],
  fines: ['id','group_id','member_id','reason','amount','status','assigned_by','assigned_on','created_at'],
  audit_logs: ['id','user_id','action','entity','entity_id','details','created_at']
};

const target = new Pool(postgresConfig());

const mysqlConfig = process.env.MYSQL_URL ? process.env.MYSQL_URL : {
  host: process.env.MYSQL_HOST || process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.MYSQL_PORT || process.env.DB_PORT || 3306),
  database: process.env.MYSQL_DATABASE || process.env.DB_NAME,
  user: process.env.MYSQL_USER || process.env.DB_USER,
  password: process.env.MYSQL_PASSWORD ?? process.env.DB_PASS,
  dateStrings: true,
  ...(process.env.MYSQL_SSL_CA_PATH ? { ssl: { ca: await readFile(process.env.MYSQL_SSL_CA_PATH, 'utf8'), rejectUnauthorized: true } } : {})
};

const source = await mysql.createConnection(mysqlConfig);
const client = await target.connect();
try {
  const sourceData = {};
  for (const table of Object.keys(tables)) {
    const [rows] = await source.query(`SELECT ${tables[table].map((column) => `\`${column}\``).join(',')} FROM \`${table}\``);
    sourceData[table] = rows;
  }
  await client.query('BEGIN');
  await client.query('SET CONSTRAINTS ALL DEFERRED');
  for (const table of Object.keys(tables)) {
    const count = Number((await client.query(`SELECT COUNT(*) FROM "${table}"`)).rows[0].count);
    if (count !== 0) throw new Error(`Target table ${table} is not empty; migration stopped without changing data.`);
  }
  for (const [table, columns] of Object.entries(tables)) {
    for (const row of sourceData[table]) {
      const values = columns.map((column) => row[column] ?? null);
      const markers = values.map((_, index) => `$${index + 1}`).join(',');
      await client.query(`INSERT INTO "${table}" (${columns.map((column) => `"${column}"`).join(',')}) VALUES (${markers})`, values);
    }
  }
  for (const table of Object.keys(tables)) {
    await client.query(`SELECT setval(pg_get_serial_sequence('${table}','id'),COALESCE(MAX(id),1),MAX(id) IS NOT NULL) FROM "${table}"`);
  }
  await client.query('COMMIT');
  for (const [table, rows] of Object.entries(sourceData)) console.log(`${table}: ${rows.length} rows copied`);
  console.log('MySQL to PostgreSQL migration completed.');
} catch (error) {
  await client.query('ROLLBACK').catch(() => {});
  throw error;
} finally {
  client.release();
  await source.end();
  await target.end();
}
