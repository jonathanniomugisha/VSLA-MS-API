import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import pg from 'pg';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { postgresConfig } from './db-config.js';

const { Pool } = pg;
const app = express();
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT || 3000);
const secret = process.env.JWT_SECRET || '';
if (secret.length < 32 || secret.startsWith('CHANGE_ME')) throw new Error('Set JWT_SECRET to a random secret of at least 32 characters.');
const ttl = Number(process.env.JWT_TTL || 3600);
if (!Number.isInteger(ttl) || ttl < 60 || ttl > 2592000) throw new Error('JWT_TTL must be between 60 and 2592000 seconds.');

const pool = new Pool(postgresConfig());
const prisma = new PrismaClient({ adapter: new PrismaPg(postgresConfig()) });

app.disable('x-powered-by');
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
const allowedOrigins = new Set([
  'https://vsla-circle-frontend.vercel.app',
  ...(process.env.CORS_ALLOWED_ORIGINS || '').split(',').map((value) => value.trim()).filter(Boolean)
]);
app.use(cors({
  origin(origin, callback) {
    const isLocalDevelopmentOrigin = process.env.NODE_ENV !== 'production'
      && process.env.APP_ENV !== 'production'
      && /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(origin || '');
    const isCircleVercelPreview = /^https:\/\/vsla-circle-frontend-[a-z0-9-]+-jonathan-429f\.vercel\.app$/.test(origin || '');
    if (!origin || allowedOrigins.has('*') || allowedOrigins.has(origin) || isLocalDevelopmentOrigin || isCircleVercelPreview) return callback(null, true);
    return callback(new ApiError(403, 'Origin is not allowed'));
  },
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Authorization', 'Content-Type'],
  maxAge: 600
}));
app.use(express.json({ limit: '1mb' }));
app.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
app.get('/', (_req, res) => send(res, {
  data: {
    service: 'VSLA Management API',
    status: 'running',
    health: '/api/health',
    docs: '/api/docs',
    openapi: '/docs/openapi.yaml'
  }
}));
app.get(['/api/docs','/swagger'], (_req, res) => {
  res.removeHeader('Content-Security-Policy');
  res.sendFile(path.join(projectRoot, 'public', 'swagger.html'));
});
app.get('/docs/openapi.yaml', (_req, res) => res.sendFile(path.join(projectRoot, 'docs', 'openapi.yaml')));

class ApiError extends Error {
  constructor(status, message, errors) { super(message); this.status = status; this.errors = errors; }
}
const route = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
const send = (res, body, status = 200) => res.status(status).json({ success: true, ...body });
const fail = (status, message, errors) => { throw new ApiError(status, message, errors); };
const required = (body, fields) => {
  const errors = {};
  for (const field of fields) {
    const value = body?.[field];
    if (value === undefined || value === null || value === '' || (typeof value === 'string' && !value.trim())) errors[field] = 'This field is required';
    else if (!['string', 'number'].includes(typeof value)) errors[field] = 'Must be a string or number';
  }
  if (Object.keys(errors).length) fail(422, 'Validation failed', errors);
  return body;
};
const isString = (value) => typeof value === 'string';
const validDate = (value) => isString(value) && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
const validEmail = (value) => isString(value) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const positiveId = (value) => /^(?:[1-9]\d*)$/.test(String(value));
const positiveAmount = (value) => Number.isFinite(Number(value)) && Number(value) > 0 && Number(value) <= 9999999999.99;
const listWindow = (query) => {
  const page = Number(query.page || 1), perPage = Number(query.per_page || 25);
  if (!Number.isInteger(page) || page < 1 || page > 1000000 || !Number.isInteger(perPage) || perPage < 1 || perPage > 100) fail(422, 'page must not exceed 1000000 and per_page must not exceed 100');
  return { page, per_page: perPage, offset: (page - 1) * perPage };
};
const pageInfo = (page, perPage, total) => ({ page, per_page: perPage, total, total_pages: Math.ceil(total / perPage) });
const audit = async (user, action, entity, id = null, details = {}, executor = pool) => {
  await executor.query('INSERT INTO audit_logs(user_id,action,entity,entity_id,details) VALUES($1,$2,$3,$4,$5)', [user?.id == null ? null : String(user.id), action, entity, id == null ? null : String(id), details]);
};
const allow = (user, roles) => { if (!roles.includes(user.role)) fail(403, 'You do not have permission'); };
const auth = route(async (req, _res, next) => {
  const header = req.get('authorization') || '';
  const match = /^\s*Bearer\s+([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)\s*$/i.exec(header);
  if (!match) fail(401, 'Bearer token required');
  let claims;
  try { claims = jwt.verify(match[1], secret, { algorithms: ['HS256'] }); }
  catch { fail(401, 'Token expired or invalid'); }
  const record = await prisma.user.findUnique({
    where: { id: BigInt(claims.sub) },
    select: { id: true, fullName: true, email: true, role: true, groupId: true, status: true }
  });
  if (!record || record.status !== 'active') fail(403, 'Account is not active');
  if (record.role !== 'admin' && record.groupId === null) fail(403, 'Account is not assigned to a group');
  req.user = {
    id: record.id.toString(), full_name: record.fullName, email: record.email,
    role: record.role, group_id: record.groupId?.toString() ?? null, status: record.status
  };
  next();
});
const requireGroup = async (user, requested, adminRequired = false) => {
  if (!requested && user.role === 'member') requested = user.group_id;
  if (!requested && user.role === 'admin' && !adminRequired) fail(422, 'group_id is required');
  if (!requested) fail(422, 'group_id is required');
  if (user.role !== 'admin' && String(user.group_id) !== String(requested)) fail(403, 'Forbidden');
  const { rows } = await pool.query('SELECT id FROM vsla_groups WHERE id=$1', [requested]);
  if (!rows.length) fail(404, 'Group not found');
  return requested;
};
const dateRange = (query, conditions, params, column) => {
  const { from, to } = query;
  if (from && !validDate(from)) fail(422, 'from must use YYYY-MM-DD format');
  if (to && !validDate(to)) fail(422, 'to must use YYYY-MM-DD format');
  if (from && to && from > to) fail(422, 'from must be on or before to');
  if (from) { params.push(from); conditions.push(`${column} >= $${params.length}`); }
  if (to) { params.push(to); conditions.push(`${column} < ($${params.length}::date + INTERVAL '1 day')`); }
};
const groupScope = (user, query, column, params, conditions) => {
  if (user.role !== 'admin') {
    if (query.group_id && String(query.group_id) !== String(user.group_id)) fail(403, 'Forbidden');
    params.push(user.group_id); conditions.push(`${column}=$${params.length}`);
  } else if (query.group_id) {
    if (!positiveId(query.group_id)) fail(422, 'group_id must be a positive integer');
    params.push(query.group_id); conditions.push(`${column}=$${params.length}`);
  }
};
const queryFilter = (query, key, allowed) => {
  if (!query[key]) return null;
  if (!allowed.includes(query[key])) fail(422, `Invalid ${key}`);
  return query[key];
};
const runTransaction = async (work) => {
  const client = await pool.connect();
  try { await client.query('BEGIN'); const result = await work(client); await client.query('COMMIT'); return result; }
  catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
};
const repaymentBalance = async (executor, loan) => {
  const { rows } = await executor.query('SELECT COALESCE(SUM(amount),0) AS paid FROM repayments WHERE loan_id=$1', [loan.id]);
  const due = Number(loan.principal) * (1 + Number(loan.interest_rate) / 100);
  const paid = Number(rows[0].paid);
  return { due, paid, remaining: Math.max(0, due - paid) };
};

app.get('/api/health', route(async (_req, res) => {
  try { await pool.query('SELECT 1'); await prisma.$queryRaw`SELECT 1`; }
  catch { return res.status(503).json({ success: false, message: 'Database unavailable' }); }
  const requiredTables = ['users','vsla_groups','savings','loans','repayments','repayment_requests','fines','audit_logs'];
  const { rows } = await pool.query('SELECT tablename FROM pg_tables WHERE schemaname=current_schema()');
  const existing = new Set(rows.map((row) => row.tablename));
  const missing = requiredTables.filter((name) => !existing.has(name));
  if (missing.length) return res.status(503).json({ success: false, message: 'Database schema is incomplete', data: { missing_tables: missing } });
  return send(res, { data: { status: 'ok', database: 'connected', schema: 'ready' } });
}));

app.get('/api/public/groups', route(async (_req, res) => {
  const { rows } = await pool.query('SELECT id,name,location FROM vsla_groups ORDER BY name,id');
  return send(res, { data: rows });
}));

app.post('/api/register', route(async (req, res) => {
  const d = required(req.body, ['full_name','email','password','group_id']);
  if (!isString(d.full_name) || !validEmail(d.email) || !isString(d.password) || d.password.length < 8 || d.password.length > 72) fail(422, 'Use a valid email and password of 8 to 72 characters');
  if (d.full_name.length > 120 || d.email.length > 190 || (d.phone && (!isString(d.phone) || d.phone.length > 30))) fail(422, 'One or more fields exceed the supported length');
  if (!positiveId(d.group_id)) fail(422, 'group_id must be a positive integer');
  if (!(await prisma.vslaGroup.findUnique({ where: { id: BigInt(d.group_id) }, select: { id: true } }))) fail(404, 'Group not found');
  try {
    const user = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          fullName: d.full_name.trim(), email: d.email.trim().toLowerCase(), phone: d.phone || null,
          passwordHash: await bcrypt.hash(d.password, 12), role: 'member',
          groupId: BigInt(d.group_id), status: 'pending'
        },
        select: { id: true }
      });
      await tx.auditLog.create({ data: { userId: null, action: 'registration_submitted', entity: 'user', entityId: created.id, details: { ip: req.ip } } });
      return created;
    });
    return send(res, { message: 'Registration submitted. Wait for group approval.', data: { user_id: user.id.toString() } }, 201);
  } catch (error) { if (error.code === 'P2002') fail(409, 'Email already exists or group is invalid'); throw error; }
}));

app.post('/api/login', route(async (req, res) => {
  const d = required(req.body, ['email','password']);
  if (!isString(d.email) || !isString(d.password) || d.password.length > 72) fail(422, 'Invalid login details');
  const user = await prisma.user.findUnique({ where: { email: String(d.email).trim().toLowerCase() } });
  const hash = user?.passwordHash?.replace(/^\$2y\$/, '$2b$');
  if (!user || !await bcrypt.compare(String(d.password), hash || '$2b$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidinvalid')) {
    await prisma.auditLog.create({ data: { userId: null, action: 'login_failed', entity: 'auth', details: { ip: req.ip } } });
    fail(401, 'Invalid credentials');
  }
  if (user.status !== 'active') {
    await prisma.auditLog.create({ data: { userId: user.id, action: 'login_blocked', entity: 'auth', entityId: user.id, details: { status: user.status, ip: req.ip } } });
    fail(403, 'Account is pending approval or suspended');
  }
  if (user.role !== 'admin' && user.groupId === null) {
    await prisma.auditLog.create({ data: { userId: user.id, action: 'login_blocked', entity: 'auth', entityId: user.id, details: { reason: 'group_not_assigned', ip: req.ip } } });
    fail(403, 'Account is not assigned to a group');
  }
  await prisma.auditLog.create({ data: { userId: user.id, action: 'login_success', entity: 'auth', entityId: user.id, details: { ip: req.ip } } });
  const groupId = user.groupId?.toString() ?? null;
  const token = jwt.sign({ role: user.role, group_id: groupId }, secret, { algorithm: 'HS256', subject: user.id.toString(), expiresIn: ttl });
  return send(res, { data: { token, token_type: 'Bearer', expires_in: ttl, user: { id: user.id.toString(), full_name: user.fullName, role: user.role, group_id: groupId } } });
}));

app.get('/api/me', auth, route(async (req, res) => send(res, { data: req.user })));

app.put('/api/members/:id/password', auth, route(async (req, res) => {
  allow(req.user, ['admin']);
  const { password } = required(req.body, ['password']);
  if (!isString(password) || password.length < 12 || password.length > 72) fail(422, 'Password must be 12 to 72 characters');
  const result = await pool.query('UPDATE users SET password_hash=$1 WHERE id=$2', [await bcrypt.hash(password, 12), req.params.id]);
  if (!result.rowCount) fail(404, 'User not found');
  await audit(req.user, 'password_reset', 'user', req.params.id);
  return send(res, { message: 'User password reset' });
}));

app.get('/api/groups', auth, route(async (req, res) => {
  allow(req.user, ['admin']);
  const window = listWindow(req.query), params = [], conditions = [];
  if (req.query.search) { params.push(`%${String(req.query.search).replace(/[!%_]/g, (c) => `!${c}`)}%`); conditions.push(`(g.name ILIKE $${params.length} ESCAPE '!' OR g.location ILIKE $${params.length} ESCAPE '!')`); }
  const where = conditions.length ? ` WHERE ${conditions.join(' AND ')}` : '';
  const total = Number((await pool.query(`SELECT COUNT(*) FROM vsla_groups g${where}`, params)).rows[0].count);
  params.push(window.per_page, window.offset);
  const { rows } = await pool.query(`SELECT g.*,u.full_name AS creator,(SELECT COUNT(*) FROM users m WHERE m.group_id=g.id) AS member_count FROM vsla_groups g JOIN users u ON u.id=g.created_by${where} ORDER BY g.id DESC LIMIT $${params.length - 1} OFFSET $${params.length}`, params);
  return send(res, { data: rows, pagination: pageInfo(window.page, window.per_page, total) });
}));

app.post('/api/groups', auth, route(async (req, res) => {
  allow(req.user, ['admin']);
  const d = required(req.body, ['name','location','share_value']);
  if (typeof d.name !== 'string' || !d.name.trim() || d.name.length > 120 || typeof d.location !== 'string' || !d.location.trim() || d.location.length > 180 || (d.meeting_day != null && (!isString(d.meeting_day) || d.meeting_day.length > 20)) || Number(d.share_value) < 0 || Number(d.share_value) > 9999999999.99 || !Number.isFinite(Number(d.share_value))) fail(422, 'Invalid group details');
  try {
    const { rows } = await pool.query('INSERT INTO vsla_groups(name,location,meeting_day,share_value,created_by) VALUES($1,$2,$3,$4,$5) RETURNING id', [d.name.trim(),d.location.trim(),d.meeting_day || null,d.share_value,req.user.id]);
    await audit(req.user, 'create', 'group', rows[0].id);
    return send(res, { data: { id: rows[0].id } }, 201);
  } catch (error) { if (error.code === '23505') fail(409, 'Group name already exists or creator is invalid'); throw error; }
}));

app.get('/api/groups/:id', auth, route(async (req, res) => {
  if (req.user.role !== 'admin' && String(req.user.group_id) !== req.params.id) fail(403, 'Forbidden');
  const { rows } = await pool.query('SELECT * FROM vsla_groups WHERE id=$1', [req.params.id]);
  if (!rows[0]) fail(404, 'Group not found');
  return send(res, { data: rows[0] });
}));

app.put('/api/groups/:id', auth, route(async (req, res) => {
  allow(req.user, ['admin','chairperson']);
  const allowed = ['name','location','meeting_day','share_value'];
  if (Object.keys(req.body || {}).some((key) => !allowed.includes(key)) || !Object.keys(req.body || {}).length) fail(422, 'Unsupported field or no fields to update');
  if (req.body.name !== undefined && (!isString(req.body.name) || !req.body.name.trim())) fail(422, 'name cannot be empty');
  if (req.body.location !== undefined && (!isString(req.body.location) || !req.body.location.trim())) fail(422, 'location cannot be empty');
  if (req.body.meeting_day !== undefined && req.body.meeting_day !== null && (!isString(req.body.meeting_day) || req.body.meeting_day.length > 20)) fail(422, 'meeting_day must be a string of at most 20 characters');
  if (req.body.name?.length > 120 || req.body.location?.length > 180) fail(422, 'Group name or location is too long');
  if (req.body.share_value !== undefined && (!Number.isFinite(Number(req.body.share_value)) || Number(req.body.share_value) < 0 || Number(req.body.share_value) > 9999999999.99)) fail(422, 'share_value must be between zero and 9999999999.99');
  if (req.user.role !== 'admin' && String(req.user.group_id) !== req.params.id) fail(403, 'Forbidden');
  const sets = [], params = [];
  for (const field of allowed) if (Object.hasOwn(req.body, field)) { params.push(['name','location'].includes(field) ? String(req.body[field]).trim() : req.body[field]); sets.push(`${field}=$${params.length}`); }
  params.push(req.params.id); const { rowCount } = await pool.query(`UPDATE vsla_groups SET ${sets.join(',')} WHERE id=$${params.length}`, params);
  if (!rowCount) fail(404, 'Group not found');
  await audit(req.user, 'update', 'group', req.params.id);
  return send(res, { message: 'Group updated' });
}));

app.delete('/api/groups/:id', auth, route(async (req, res) => {
  allow(req.user, ['admin']);
  try { const result = await pool.query('DELETE FROM vsla_groups WHERE id=$1', [req.params.id]); if (!result.rowCount) fail(404, 'Group not found'); }
  catch (error) { if (error.code === '23503') fail(409, 'Group has linked records and cannot be deleted'); throw error; }
  await audit(req.user, 'delete', 'group', req.params.id);
  return send(res, { message: 'Group deleted' });
}));

app.get('/api/admin/audit-logs', auth, route(async (req, res) => {
  allow(req.user, ['admin']);
  const limit = Number(req.query.limit || 100), offset = Number(req.query.offset || 0), params = [], conditions = [];
  if (!Number.isInteger(limit) || limit < 1 || limit > 200 || !Number.isInteger(offset) || offset < 0 || offset > 10000000) fail(422, 'limit must not exceed 200 and offset must not exceed 10000000');
  for (const key of ['action','entity']) if (req.query[key]) { params.push(req.query[key]); conditions.push(`a.${key}=$${params.length}`); }
  if (req.query.user_id) { params.push(req.query.user_id); conditions.push(`a.user_id=$${params.length}`); }
  dateRange(req.query, conditions, params, 'a.created_at');
  const where = conditions.length ? ` WHERE ${conditions.join(' AND ')}` : '';
  const total = Number((await pool.query(`SELECT COUNT(*) FROM audit_logs a${where}`, params)).rows[0].count);
  params.push(limit, offset);
  const { rows } = await pool.query(`SELECT a.id,a.user_id,u.full_name AS actor_name,a.action,a.entity,a.entity_id,a.details,a.created_at FROM audit_logs a LEFT JOIN users u ON u.id=a.user_id${where} ORDER BY a.id DESC LIMIT $${params.length - 1} OFFSET $${params.length}`, params);
  return send(res, { data: rows, pagination: { limit, offset, total } });
}));

app.get('/api/members', auth, route(async (req, res) => {
  const groupId = req.query.group_id;
  if (!positiveId(groupId)) fail(422, 'group_id is required');
  await requireGroup(req.user, groupId);
  const memberFilter = req.user.role === 'member' ? ' AND id=$2' : '';
  const params = req.user.role === 'member' ? [groupId, req.user.id] : [groupId];
  const { rows } = await pool.query(`SELECT id,full_name,email,phone,role,group_id,status,created_at FROM users WHERE group_id=$1 AND role<>'admin'${memberFilter} ORDER BY id`, params);
  return send(res, { data: rows, pagination: { page: 1, per_page: Math.max(rows.length, 1), total: rows.length, total_pages: rows.length ? 1 : 0 } });
}));

app.post('/api/members', auth, route(async (req, res) => {
  allow(req.user, ['admin','chairperson','secretary']);
  const d = required(req.body, ['full_name','email','password','group_id']);
  if (!isString(d.full_name) || !d.full_name.trim() || d.full_name.length > 120 || !validEmail(d.email) || d.email.length > 190 || !isString(d.password) || d.password.length < 8 || d.password.length > 72 || (d.phone != null && (!isString(d.phone) || d.phone.length > 30)) || !positiveId(d.group_id)) fail(422, 'Invalid member details');
  if (req.user.role !== 'admin' && String(d.group_id) !== String(req.user.group_id)) fail(403, 'Cannot add a member to another group');
  if (!(await pool.query('SELECT 1 FROM vsla_groups WHERE id=$1', [d.group_id])).rowCount) fail(404, 'Group not found');
  try {
    const { rows } = await pool.query("INSERT INTO users(full_name,email,phone,password_hash,role,group_id,status) VALUES($1,$2,$3,$4,'member',$5,'active') RETURNING id", [String(d.full_name).trim(),String(d.email).trim().toLowerCase(),d.phone || null,await bcrypt.hash(d.password,12),d.group_id]);
    await audit(req.user, 'create', 'user', rows[0].id, { role: 'member', group_id: Number(d.group_id), status: 'active' });
    return send(res, { data: { id: rows[0].id } }, 201);
  } catch (error) { if (error.code === '23505') fail(409, 'Email already exists'); throw error; }
}));

app.get('/api/members/:id', auth, route(async (req, res) => {
  const { rows } = await pool.query('SELECT id,full_name,email,phone,role,group_id,status FROM users WHERE id=$1', [req.params.id]);
  const person = rows[0];
  if (!person || (req.user.role === 'member' && String(person.id) !== String(req.user.id))) fail(404, 'Member not found');
  if (req.user.role !== 'admin' && String(person.group_id) !== String(req.user.group_id)) fail(403, 'Forbidden');
  return send(res, { data: person });
}));

app.put('/api/members/:id', auth, route(async (req, res) => {
  allow(req.user, ['admin','chairperson','secretary']);
  const allowed = ['full_name','email','phone','status','role','group_id'];
  if (!Object.keys(req.body || {}).length || Object.keys(req.body).some((key) => !allowed.includes(key))) fail(422, 'Unsupported field or no fields to update');
  for (const field of ['full_name','email','status','role']) if (Object.hasOwn(req.body, field) && !isString(req.body[field])) fail(422, `${field} must be a string`);
  if (Object.hasOwn(req.body, 'phone') && req.body.phone !== null && !isString(req.body.phone)) fail(422, 'phone must be a string or null');
  if (req.body.full_name?.length > 120 || req.body.email?.length > 190 || req.body.phone?.length > 30) fail(422, 'Member details exceed the supported length');
  const lookup = req.user.role === 'admin'
    ? await pool.query('SELECT id,full_name,email,phone,role,group_id,status FROM users WHERE id=$1', [req.params.id])
    : await pool.query("SELECT id,full_name,email,phone,role,group_id,status FROM users WHERE id=$1 AND role='member' AND group_id=$2", [req.params.id, req.user.group_id]);
  const old = lookup.rows[0]; if (!old) fail(404, 'Member not found');
  const d = req.body, role = d.role ?? old.role, status = d.status ?? old.status;
  const validRoles = req.user.role === 'admin' ? ['admin','chairperson','treasurer','secretary','auditor','member'] : ['member','treasurer','secretary','auditor','chairperson'];
  if (!validRoles.includes(role) || !['active','pending','suspended'].includes(status)) fail(422, 'Invalid role or status');
  if (Object.hasOwn(d, 'email') && !validEmail(d.email)) fail(422, 'email must be a valid email address');
  if (Object.hasOwn(d, 'group_id') && req.user.role !== 'admin') fail(403, 'Only administrators can change a user group');
  let groupId = role === 'admin' ? null : (Object.hasOwn(d, 'group_id') ? d.group_id : old.group_id);
  if (role === 'admin' && Object.hasOwn(d, 'group_id') && d.group_id !== null) fail(422, 'Admin accounts cannot be assigned to a group');
  if (role !== 'admin' && (!positiveId(groupId) || !(await pool.query('SELECT 1 FROM vsla_groups WHERE id=$1', [groupId])).rowCount)) fail(422, 'A valid group_id is required for non-admin users');
  if (req.user.role === 'admin' && String(req.user.id) === String(req.params.id) && (role !== 'admin' || status !== 'active')) fail(409, 'You cannot deactivate or demote your own admin account');
  if (old.role === 'admin' && old.status === 'active' && (role !== 'admin' || status !== 'active')) {
    const { rows } = await pool.query("SELECT COUNT(*) FROM users WHERE role='admin' AND status='active' AND id<>$1", [req.params.id]);
    if (Number(rows[0].count) === 0) fail(409, 'Cannot deactivate or demote the last active admin');
  }
  try {
    await pool.query('UPDATE users SET full_name=$1,email=$2,phone=$3,role=$4,group_id=$5,status=$6 WHERE id=$7', [d.full_name?.trim() ?? old.full_name,d.email?.trim().toLowerCase() ?? old.email,Object.hasOwn(d,'phone') ? d.phone : old.phone,role,groupId,status,req.params.id]);
  } catch (error) { if (error.code === '23505') fail(409, 'Email already exists'); throw error; }
  await audit(req.user, 'update', 'user', req.params.id, { role, group_id: groupId, status });
  return send(res, { message: 'User updated' });
}));

app.put('/api/members/:id/approval', auth, route(async (req, res) => {
  allow(req.user, ['admin','chairperson']);
  const { status } = required(req.body, ['status']);
  if (!['active','suspended'].includes(status)) fail(422, 'Status must be active or suspended');
  const result = await pool.query("UPDATE users SET status=$1 WHERE id=$2 AND role='member' AND ($3='admin' OR group_id=$4) RETURNING id", [status,req.params.id,req.user.role,req.user.group_id]);
  if (!result.rowCount) fail(404, 'Pending member not found or unchanged');
  await audit(req.user, `member_${status}`, 'member', req.params.id);
  return send(res, { message: 'Member status updated' });
}));

app.delete('/api/members/:id', auth, route(async (req, res) => {
  allow(req.user, ['admin','chairperson']);
  const lookup = req.user.role === 'admin' ? await pool.query('SELECT id,role,status FROM users WHERE id=$1', [req.params.id]) : await pool.query("SELECT id,role,status FROM users WHERE id=$1 AND role='member' AND group_id=$2", [req.params.id,req.user.group_id]);
  const target = lookup.rows[0]; if (!target) fail(404, 'Member not found');
  if (req.user.role === 'admin' && String(req.user.id) === String(req.params.id)) fail(409, 'You cannot delete your own admin account');
  if (target.role === 'admin' && target.status === 'active') {
    const { rows } = await pool.query("SELECT COUNT(*) FROM users WHERE role='admin' AND status='active' AND id<>$1", [req.params.id]);
    if (Number(rows[0].count) === 0) fail(409, 'Cannot delete the last active admin');
  }
  try { await pool.query('DELETE FROM users WHERE id=$1', [req.params.id]); }
  catch (error) { if (error.code === '23503') fail(409, 'User has linked records and cannot be deleted; suspend the account instead'); throw error; }
  await audit(req.user, 'delete', 'user', req.params.id);
  return send(res, { message: 'User deleted' });
}));

app.get('/api/savings/members', auth, route(async (req, res) => {
  allow(req.user, ['treasurer']);
  const { rows } = await pool.query("SELECT id AS member_id,full_name FROM users WHERE group_id=$1 AND role='member' AND status='active' ORDER BY full_name,id", [req.user.group_id]);
  return send(res, { data: rows, total: rows.length });
}));

app.get('/api/savings', auth, route(async (req, res) => {
  const gid = await requireGroup(req.user, req.query.group_id);
  const params = [gid]; let memberClause = '';
  if (req.user.role === 'member') { params.push(req.user.id); memberClause = ` AND m.id=$${params.length}`; }
  const { rows } = await pool.query(`SELECT m.id AS member_id,m.full_name AS member_name,m.role,m.status,s.id AS saving_id,s.amount,s.transaction_date,s.recorded_by,s.note FROM users m LEFT JOIN savings s ON s.member_id=m.id AND s.group_id=m.group_id WHERE m.group_id=$1 AND m.role<>'admin'${memberClause} ORDER BY m.id,s.transaction_date DESC,s.id DESC`, params);
  const grouped = new Map();
  for (const row of rows) {
    if (!grouped.has(row.member_id)) grouped.set(row.member_id, { member_id: row.member_id, member_name: row.member_name, role: row.role, status: row.status, savings: [] });
    if (row.saving_id) grouped.get(row.member_id).savings.push({ id: row.saving_id, amount: row.amount, transaction_date: row.transaction_date, recorded_by: row.recorded_by, note: row.note });
  }
  const data = [...grouped.values()]; return send(res, { data, total: data.length });
}));

app.post('/api/savings', auth, route(async (req, res) => {
  allow(req.user, ['treasurer']);
  const d = required(req.body, ['member_id','amount','transaction_date']);
  if (!positiveId(d.member_id) || !positiveAmount(d.amount) || !validDate(d.transaction_date) || (d.note != null && !isString(d.note))) fail(422, 'Invalid contribution details');
  const member = (await pool.query("SELECT id,group_id FROM users WHERE id=$1 AND role='member' AND status='active'", [d.member_id])).rows[0];
  if (!member || String(member.group_id) !== String(req.user.group_id)) fail(404, 'Active member not found in your group');
  const { rows } = await pool.query('INSERT INTO savings(group_id,member_id,amount,transaction_date,recorded_by,note) VALUES($1,$2,$3,$4,$5,$6) RETURNING id', [member.group_id,member.id,d.amount,d.transaction_date,req.user.id,d.note || null]);
  await audit(req.user, 'create', 'saving', rows[0].id, { member_id: Number(member.id), amount: Number(d.amount) });
  return send(res, { data: { id: rows[0].id } }, 201);
}));

app.get('/api/loans', auth, route(async (req, res) => {
  const window = listWindow(req.query), params = [], conditions = [];
  groupScope(req.user, req.query, 'l.group_id', params, conditions);
  if (req.user.role === 'member') {
    if (req.query.member_id && String(req.query.member_id) !== String(req.user.id)) fail(403, 'Forbidden');
    params.push(req.user.id); conditions.push(`l.member_id=$${params.length}`);
  } else if (req.query.member_id) { params.push(req.query.member_id); conditions.push(`l.member_id=$${params.length}`); }
  const status = queryFilter(req.query, 'status', ['pending','approved','rejected','completed']);
  if (status) { params.push(status); conditions.push(`l.status=$${params.length}`); }
  dateRange(req.query, conditions, params, 'l.requested_at');
  const where = conditions.length ? ` WHERE ${conditions.join(' AND ')}` : '';
  const total = Number((await pool.query(`SELECT COUNT(*) FROM loans l${where}`, params)).rows[0].count);
  params.push(window.per_page, window.offset);
  const { rows } = await pool.query(`SELECT l.*,m.full_name AS member_name FROM loans l JOIN users m ON m.id=l.member_id${where} ORDER BY l.requested_at DESC,l.id DESC LIMIT $${params.length - 1} OFFSET $${params.length}`, params);
  return send(res, { data: rows, pagination: pageInfo(window.page, window.per_page, total) });
}));

app.post('/api/loans', auth, route(async (req, res) => {
  allow(req.user, ['admin','chairperson','treasurer','secretary','member']);
  const d = required(req.body, ['principal','purpose']);
  const memberId = req.user.role === 'member' ? req.user.id : d.member_id;
  if (req.user.role === 'member' && d.member_id && String(d.member_id) !== String(req.user.id)) fail(403, 'Members can submit loan applications only for themselves');
  if (!positiveId(memberId) || !positiveAmount(d.principal) || !isString(d.purpose) || Number(d.interest_rate || 0) < 0 || Number(d.interest_rate || 0) > 999.99) fail(422, 'Invalid loan application details');
  const member = (await pool.query("SELECT id,group_id FROM users WHERE id=$1 AND role='member' AND status='active'", [memberId])).rows[0];
  if (!member || (req.user.role !== 'admin' && String(member.group_id) !== String(req.user.group_id))) fail(404, 'Active member not found in your group');
  const { rows } = await pool.query('INSERT INTO loans(group_id,member_id,principal,interest_rate,purpose) VALUES($1,$2,$3,$4,$5) RETURNING id,status', [member.group_id,memberId,d.principal,d.interest_rate || 0,d.purpose.trim()]);
  await audit(req.user, 'create', 'loan', rows[0].id, { member_id: Number(memberId), principal: Number(d.principal) });
  return send(res, { message: 'Loan application submitted and awaiting approval', data: rows[0] }, 201);
}));

app.get('/api/loans/:id', auth, route(async (req, res) => {
  const { rows } = await pool.query("SELECT * FROM loans WHERE id=$1 AND ($2='admin' OR group_id=$3) AND ($2<>'member' OR member_id=$4)", [req.params.id,req.user.role,req.user.group_id,req.user.id]);
  if (!rows[0]) fail(404, 'Loan not found'); return send(res, { data: rows[0] });
}));

app.put('/api/loans/:id/decision', auth, route(async (req, res) => {
  allow(req.user, ['admin','chairperson']);
  const { status } = required(req.body, ['status']); if (!['approved','rejected'].includes(status)) fail(422, 'Status must be approved or rejected');
  const { rowCount } = await pool.query("UPDATE loans SET status=$1,decision_by=$2,decision_at=CURRENT_TIMESTAMP WHERE id=$3 AND status='pending' AND ($4='admin' OR group_id=$5)", [status,req.user.id,req.params.id,req.user.role,req.user.group_id]);
  if (!rowCount) fail(404, 'Pending loan not found'); await audit(req.user, `loan_${status}`, 'loan', req.params.id); return send(res, { message: 'Loan decision saved' });
}));

app.delete('/api/loans/:id', auth, route(async (req, res) => {
  allow(req.user, ['admin','chairperson']);
  const { rowCount } = await pool.query("DELETE FROM loans WHERE id=$1 AND status='pending' AND ($2='admin' OR group_id=$3)", [req.params.id,req.user.role,req.user.group_id]);
  if (!rowCount) fail(404, 'Pending loan not found'); await audit(req.user, 'delete', 'loan', req.params.id); return send(res, { message: 'Loan deleted' });
}));

app.get('/api/repayments', auth, route(async (req, res) => {
  const gid = await requireGroup(req.user, req.query.group_id), params = [gid]; let memberClause = '';
  if (req.user.role === 'member') { params.push(req.user.id); memberClause = ` AND r.member_id=$${params.length}`; }
  const { rows } = await pool.query(`SELECT r.id,r.loan_id,r.member_id,m.full_name AS member_name,r.amount,r.paid_on,r.received_by,r.created_at FROM repayments r JOIN loans l ON l.id=r.loan_id JOIN users m ON m.id=r.member_id WHERE l.group_id=$1${memberClause} ORDER BY r.paid_on DESC,r.id DESC`, params);
  return send(res, { data: rows, total: rows.length });
}));

app.get('/api/repayment-requests', auth, route(async (req, res) => {
  if (req.user.role !== 'member') allow(req.user, ['admin','chairperson','treasurer','auditor']);
  const gid = await requireGroup(req.user, req.query.group_id), params = [gid]; let memberClause = '';
  if (req.user.role === 'member') { params.push(req.user.id); memberClause = ` AND r.member_id=$${params.length}`; }
  const { rows } = await pool.query(`SELECT r.id,r.loan_id,r.member_id,r.amount,r.status,r.requested_by,r.requested_at,r.decision_by,r.decision_at,r.decision_note,r.recorded_by,r.recorded_at,r.repayment_id,m.full_name AS member_name FROM repayment_requests r JOIN users m ON m.id=r.member_id WHERE r.group_id=$1${memberClause} ORDER BY m.id,r.requested_at DESC,r.id DESC`, params);
  const grouped = new Map();
  for (const row of rows) {
    if (!grouped.has(row.member_id)) grouped.set(row.member_id, { member_id: row.member_id, member_name: row.member_name, requests: [] });
    grouped.get(row.member_id).requests.push({ request_id: row.id, loan_id: row.loan_id, amount: row.amount, status: row.status, requested_by: row.requested_by, requested_at: row.requested_at, decision_by: row.decision_by, decision_at: row.decision_at, decision_note: row.decision_note, recorded_by: row.recorded_by, recorded_at: row.recorded_at, repayment_id: row.repayment_id });
  }
  const data = [...grouped.values()]; return send(res, { data, total: data.length });
}));

app.post('/api/repayment-requests', auth, route(async (req, res) => {
  allow(req.user, ['member','treasurer']);
  const d = required(req.body, ['loan_id','amount']); if (!positiveId(d.loan_id) || !positiveAmount(d.amount)) fail(422, 'Invalid repayment request');
  const loan = (await pool.query("SELECT l.*,m.status AS member_status FROM loans l JOIN users m ON m.id=l.member_id WHERE l.id=$1 AND l.status='approved'", [d.loan_id])).rows[0];
  if (!loan || loan.member_status !== 'active' || String(loan.group_id) !== String(req.user.group_id) || (req.user.role === 'member' && String(loan.member_id) !== String(req.user.id))) fail(404, 'Approved loan not found for this group or member');
  const balance = await repaymentBalance(pool, loan);
  const reserved = Number((await pool.query("SELECT COALESCE(SUM(amount),0) AS total FROM repayment_requests WHERE loan_id=$1 AND status='approved'", [loan.id])).rows[0].total);
  if (Number(d.amount) > balance.remaining - reserved + 0.0001) fail(422, 'Repayment request exceeds the available loan balance');
  const { rows } = await pool.query('INSERT INTO repayment_requests(group_id,loan_id,member_id,amount,requested_by) VALUES($1,$2,$3,$4,$5) RETURNING id,status', [loan.group_id,loan.id,loan.member_id,d.amount,req.user.id]);
  await audit(req.user, 'create', 'repayment_request', rows[0].id, { loan_id: Number(loan.id), member_id: Number(loan.member_id), amount: Number(d.amount) });
  return send(res, { data: { request_id: rows[0].id, status: rows[0].status } }, 201);
}));

app.put('/api/repayment-requests/:id/decision', auth, route(async (req, res) => {
  allow(req.user, ['chairperson']);
  const { status } = required(req.body, ['status']), note = req.body.decision_note || null;
  if (!['approved','rejected'].includes(status) || (note != null && (!isString(note) || note.length > 255))) fail(422, 'Invalid repayment decision');
  const data = await runTransaction(async (client) => {
    const request = (await client.query('SELECT * FROM repayment_requests WHERE id=$1 AND group_id=$2 FOR UPDATE', [req.params.id,req.user.group_id])).rows[0];
    if (!request) fail(404, 'Repayment request not found');
    if (request.status !== 'pending') fail(409, 'Repayment request is no longer pending');
    if (status === 'approved') {
      const loan = (await client.query('SELECT * FROM loans WHERE id=$1 AND group_id=$2 FOR UPDATE', [request.loan_id,request.group_id])).rows[0];
      if (!loan || loan.status !== 'approved') fail(409, 'Approved loan is no longer available');
      const balance = await repaymentBalance(client, loan);
      const reserved = Number((await client.query("SELECT COALESCE(SUM(amount),0) AS total FROM repayment_requests WHERE loan_id=$1 AND status='approved'", [loan.id])).rows[0].total);
      if (Number(request.amount) > balance.remaining - reserved + 0.0001) fail(422, 'Repayment request exceeds the available loan balance');
    }
    await client.query('UPDATE repayment_requests SET status=$1,decision_by=$2,decision_at=CURRENT_TIMESTAMP,decision_note=$3 WHERE id=$4', [status,req.user.id,note,req.params.id]);
    await audit(req.user, `repayment_request_${status}`, 'repayment_request', req.params.id, { loan_id: Number(request.loan_id), amount: Number(request.amount) }, client);
    return request;
  });
  return send(res, { message: `Repayment request ${status}` });
}));

app.post('/api/repayments', auth, route(async (req, res) => {
  allow(req.user, ['treasurer']);
  const d = required(req.body, ['request_id','paid_on']); if (!positiveId(d.request_id) || !validDate(d.paid_on)) fail(422, 'Invalid repayment details');
  const data = await runTransaction(async (client) => {
    const request = (await client.query('SELECT * FROM repayment_requests WHERE id=$1 AND group_id=$2 FOR UPDATE', [d.request_id,req.user.group_id])).rows[0];
    if (!request) fail(404, 'Repayment request not found');
    if (request.status !== 'approved') fail(409, 'Only approved repayment requests can be recorded');
    const loan = (await client.query('SELECT * FROM loans WHERE id=$1 AND group_id=$2 FOR UPDATE', [request.loan_id,request.group_id])).rows[0];
    if (!loan || loan.status !== 'approved') fail(409, 'Approved loan is no longer available');
    const balance = await repaymentBalance(client, loan), amount = Number(request.amount);
    if (amount > balance.remaining + 0.0001) fail(422, 'Repayment request exceeds the outstanding loan balance');
    const { rows } = await client.query('INSERT INTO repayments(loan_id,member_id,amount,paid_on,received_by) VALUES($1,$2,$3,$4,$5) RETURNING id', [loan.id,request.member_id,amount,d.paid_on,req.user.id]);
    const repaymentId = rows[0].id, paidAfter = balance.paid + amount;
    if (paidAfter >= balance.due - 0.0001) await client.query("UPDATE loans SET status='completed' WHERE id=$1", [loan.id]);
    await client.query("UPDATE repayment_requests SET status='recorded',recorded_by=$1,recorded_at=CURRENT_TIMESTAMP,repayment_id=$2 WHERE id=$3", [req.user.id,repaymentId,d.request_id]);
    await audit(req.user, 'create', 'repayment', repaymentId, { request_id: Number(d.request_id), loan_id: Number(loan.id), amount }, client);
    return { repayment_id: repaymentId, request_id: d.request_id, amount, outstanding_balance: Math.max(0,balance.due-paidAfter), loan_id: loan.id };
  });
  delete data.loan_id;
  return send(res, { data }, 201);
}));

app.get('/api/fines', auth, route(async (req, res) => {
  const gid = await requireGroup(req.user, req.query.group_id), params = [gid]; let memberClause = '';
  if (req.user.role === 'member') { params.push(req.user.id); memberClause = ` AND f.member_id=$${params.length}`; }
  const { rows } = await pool.query(`SELECT f.id,f.member_id,f.reason,f.amount,f.assigned_on,f.status,m.full_name AS member_name FROM fines f JOIN users m ON m.id=f.member_id WHERE f.group_id=$1${memberClause} ORDER BY m.id,f.assigned_on DESC,f.id DESC`, params);
  const grouped = new Map();
  for (const row of rows) {
    if (!grouped.has(row.member_id)) grouped.set(row.member_id, { member_id: row.member_id, member_name: row.member_name, fines: [] });
    grouped.get(row.member_id).fines.push({ id: row.id, reason: row.reason, amount: row.amount, assigned_on: row.assigned_on, status: row.status });
  }
  const data = [...grouped.values()]; return send(res, { data, total: data.length });
}));

app.post('/api/fines', auth, route(async (req, res) => {
  allow(req.user, ['admin','chairperson','secretary']);
  const d = required(req.body, ['member_id','reason','amount','assigned_on']);
  if (!positiveId(d.member_id) || !positiveAmount(d.amount) || !validDate(d.assigned_on) || !isString(d.reason) || !d.reason.trim()) fail(422, 'Invalid fine details');
  const member = (await pool.query("SELECT id,group_id FROM users WHERE id=$1 AND status='active'", [d.member_id])).rows[0];
  if (!member || (req.user.role !== 'admin' && String(member.group_id) !== String(req.user.group_id))) fail(404, 'Member not found in your group');
  const { rows } = await pool.query('INSERT INTO fines(group_id,member_id,reason,amount,assigned_by,assigned_on) VALUES($1,$2,$3,$4,$5,$6) RETURNING id', [member.group_id,member.id,d.reason,d.amount,req.user.id,d.assigned_on]);
  await audit(req.user, 'create', 'fine', rows[0].id, { member_id: Number(member.id), amount: Number(d.amount) });
  return send(res, { data: { id: rows[0].id } }, 201);
}));

app.put('/api/fines/:id', auth, route(async (req, res) => {
  allow(req.user, ['admin','treasurer']);
  const { status } = required(req.body, ['status']); if (!['paid','waived'].includes(status)) fail(422, 'Status must be paid or waived');
  const { rowCount } = await pool.query("UPDATE fines SET status=$1 WHERE id=$2 AND status='unpaid' AND ($3='admin' OR group_id=$4)", [status,req.params.id,req.user.role,req.user.group_id]);
  if (!rowCount) fail(404, 'Unpaid fine not found'); await audit(req.user, `fine_${status}`, 'fine', req.params.id); return send(res, { message: 'Fine status updated' });
}));

app.get('/api/reports/group-summary', auth, route(async (req, res) => {
  const groupId = await requireGroup(req.user, req.query.group_id);
  const { rows } = await pool.query("SELECT (SELECT COUNT(*) FROM users WHERE group_id=$1 AND status='active') AS active_members,(SELECT COALESCE(SUM(amount),0) FROM savings WHERE group_id=$1) AS total_savings,(SELECT COALESCE(SUM(principal),0) FROM loans WHERE group_id=$1 AND status IN ('approved','completed')) AS approved_loan_principal,(SELECT COALESCE(SUM(amount),0) FROM fines WHERE group_id=$1 AND status='unpaid') AS unpaid_fines", [groupId]);
  return send(res, { data: rows[0] });
}));

app.use((_req, _res, next) => next(new ApiError(404, 'Route not found')));
app.use((error, _req, res, _next) => {
  if (res.headersSent) return;
  const debug = process.env.NODE_ENV !== 'production' && process.env.APP_DEBUG === 'true';
  let status = error.status || 500, message = error.message || 'Server error';
  if (error.code === '23505') { status = 409; message = 'Request conflicts with existing data'; }
  else if (error.code === '23503') { status = 409; message = 'A linked record prevents this change'; }
  else if (error.code === 'P2002') { status = 409; message = 'Request conflicts with existing data'; }
  else if (error.code === 'P2025') { status = 404; message = 'Requested record was not found'; }
  else if (error.code?.startsWith('22')) { status = 422; message = 'Request data is outside the supported range'; }
  else if (error.code?.startsWith('08') || error.code?.startsWith('P10') || ['ECONNREFUSED','ENOTFOUND','ETIMEDOUT','ECONNRESET','28P01','3D000','57P01'].includes(error.code)) { status = 503; message = 'Database unavailable'; }
  if (status >= 500) { console.error(error); if (!debug) message = 'Server error'; }
  const body = { success: false, message };
  if (error.errors) body.errors = error.errors;
  if (status >= 500 && debug) body.error = error.message;
  res.status(status).json(body);
});

const server = app.listen(port, '0.0.0.0', () => console.log(`VSLA API listening on ${port}`));
const shutdown = () => server.close(async () => { await pool.end(); await prisma.$disconnect(); process.exit(0); });
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
