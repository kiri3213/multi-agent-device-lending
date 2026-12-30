import Fastify, { type FastifyServerOptions } from 'fastify';
import cookie from '@fastify/cookie';
import type { DatabaseSync } from 'node:sqlite';
import { openDatabase, initializeSchema } from './db.js';
import {
  COOKIE_NAME,
  SESSION_TTL_SECONDS,
  createSession,
  findSessionUser,
  findUser,
  hashPassword,
  publicUser,
  tokenDigest,
  verifyPassword,
  type PublicUser
} from './auth.js';
import { DEVICE_CATEGORIES, validateDeviceInput } from './device-validation.js';
import { registerLoanRoutes } from './loans.js';

declare module 'fastify' {
  interface FastifyRequest { currentUser?: PublicUser }
}

type LoginBody = { username: string; password: string };
const usernamePattern = /^[\p{L}\p{N}._-]+$/u;
function validateLoginBody(body: unknown): { value?: LoginBody; message?: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { message: '请输入账号和密码' };
  const input = body as Record<string, unknown>;
  if (typeof input.username !== 'string' || typeof input.password !== 'string') return { message: '账号和密码必须是文本' };
  if (!input.username.trim() || !input.password) return { message: '账号和密码不能为空' };
  if (input.username.length > 64 || input.password.length > 256) return { message: '账号或密码长度超出限制' };
  if (!usernamePattern.test(input.username)) return { message: '账号格式不正确' };
  return { value: { username: input.username, password: input.password } };
}

export function buildApp(db: DatabaseSync, logger: FastifyServerOptions['logger'] = false, clock: () => Date = () => new Date()) {
  const app = Fastify({ logger, bodyLimit: 8192 });
  app.register(cookie);

  app.addHook('onRequest', async (request, reply) => {
    const matchedRoute = request.routeOptions.url;
    let decodedPath = '';
    try {
      decodedPath = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname);
    } catch {
      // Malformed paths are handled as non-public below.
    }
    const isApiRoute = matchedRoute?.startsWith('/api/') ?? decodedPath.startsWith('/api/');
    if (!isApiRoute) return;
    if (request.method === 'POST' && matchedRoute === '/api/auth/login') return;
    const token = request.cookies[COOKIE_NAME];
    const user = findSessionUser(db, token);
    if (!user) {
      reply.code(401).send({ message: '请先登录' });
      return;
    }
    request.currentUser = user;
  });

  app.post('/api/auth/login', async (request, reply) => {
    const validated = validateLoginBody(request.body);
    if (!validated.value) return reply.code(400).send({ message: validated.message });
    const user = findUser(db, validated.value.username);
    // Use a fixed fake salt/hash path for nonexistent accounts to keep the outward failure indistinguishable.
    const fake = await hashPassword('invalid-account-password', 'device-lending-fixed-fake-salt');
    const valid = user
      ? await verifyPassword(validated.value.password, user.password_salt, user.password_hash)
      : await verifyPassword(validated.value.password, fake.salt, fake.hash);
    if (!user || !valid) return reply.code(401).send({ message: '账号或密码错误' });
    const session = createSession(db, user.id);
    request.log.info('Login succeeded');
    reply.setCookie(COOKIE_NAME, session.token, {
      httpOnly: true, sameSite: 'strict', path: '/', secure: false,
      maxAge: SESSION_TTL_SECONDS
    });
    return { user: publicUser(user) };
  });

  app.post('/api/auth/logout', async (request, reply) => {
    const token = request.cookies[COOKIE_NAME];
    if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenDigest(token));
    reply.clearCookie(COOKIE_NAME, { path: '/', httpOnly: true, sameSite: 'strict' });
    return { ok: true };
  });

  app.get('/api/auth/me', async (request) => ({ user: request.currentUser }));

  app.get('/api/admin/users', async (request, reply) => {
    if (request.currentUser?.role !== 'admin') return reply.code(403).send({ message: '没有权限访问此内容' });
    const users = db.prepare('SELECT id, username, name, role FROM users ORDER BY id').all() as PublicUser[];
    return { users };
  });

  app.get('/api/devices', async (request, reply) => {
    const admin = request.currentUser?.role === 'admin';
    const query = request.query as Record<string, unknown>;
    const pageText = query.page === undefined ? '1' : String(query.page);
    if (!/^[1-9]\d*$/.test(pageText)) return reply.code(400).send({ message: '页码必须是正整数' });
    const page = Number(pageText);
    if (!Number.isSafeInteger(page)) return reply.code(400).send({ message: '页码必须是正整数' });
    for (const key of ['q', 'category', 'status']) {
      if (query[key] !== undefined && typeof query[key] !== 'string') {
        return reply.code(400).send({ message: '查询参数格式不正确' });
      }
    }
    if (query.category && !DEVICE_CATEGORIES.includes(query.category as typeof DEVICE_CATEGORIES[number])) {
      return reply.code(400).send({ message: '设备分类不正确' });
    }
    const deviceStatuses = ['available', 'pending', 'borrowed', 'disabled', 'enabled'];
    if (query.status && !deviceStatuses.includes(String(query.status))) {
      return reply.code(400).send({ message: '设备状态不正确' });
    }
    const clauses: string[] = []; const values: (string | number)[] = [];
    if (!admin) clauses.push('disabled = 0');
    if (query.status === 'disabled') {
      if (!admin) return { devices: [], total: 0, page, pageSize: 12 };
      clauses.push('disabled = 1');
    } else if (query.status === 'available') {
      clauses.push(
        "disabled = 0 AND NOT EXISTS (SELECT 1 FROM loans l WHERE l.device_id=devices.id AND l.status IN ('pending','borrowed'))"
      );
    } else if (query.status === 'pending') {
      clauses.push(
        "disabled = 0 AND EXISTS (SELECT 1 FROM loans l WHERE l.device_id=devices.id AND l.status='pending')"
      );
    } else if (query.status === 'borrowed') {
      clauses.push(
        "disabled = 0 AND EXISTS (SELECT 1 FROM loans l WHERE l.device_id=devices.id AND l.status='borrowed')"
      );
    } else if (query.status === 'enabled') {
      clauses.push('disabled = 0');
    }
    if (query.category) {
      clauses.push('category = ?');
      values.push(String(query.category));
    }
    if (query.q) {
      clauses.push('(instr(lower(name), lower(?)) > 0 OR instr(lower(code), lower(?)) > 0)');
      values.push(String(query.q), String(query.q));
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const total = (db.prepare(`SELECT count(*) AS count FROM devices ${where}`).get(...values) as { count: number }).count;
    const deviceQuery = `
      SELECT id, code, name, category, location, note, disabled,
        CASE WHEN disabled=1 THEN 'disabled'
          WHEN EXISTS (SELECT 1 FROM loans l WHERE l.device_id=devices.id AND l.status='pending') THEN 'pending'
          WHEN EXISTS (SELECT 1 FROM loans l WHERE l.device_id=devices.id AND l.status='borrowed') THEN 'borrowed'
          ELSE 'available' END AS loanStatus
      FROM devices ${where}
      ORDER BY id DESC
      LIMIT 12 OFFSET ?
    `;
    const devices = db.prepare(deviceQuery).all(...values, (page - 1) * 12);
    return { devices, total, page, pageSize: 12 };
  });
  app.post('/api/admin/devices', async (request, reply) => {
    if (request.currentUser?.role !== 'admin') return reply.code(403).send({ message: '没有权限访问此内容' });
    const valid = validateDeviceInput(request.body, true);
    if (!valid.value) return reply.code(400).send({ message: valid.message });
    try {
      const d = valid.value;
      const result = db.prepare('INSERT INTO devices(code,name,category,location,note) VALUES(?,?,?,?,?)')
        .run(d.code, d.name, d.category, d.location, d.note);
      const device = db.prepare('SELECT id,code,name,category,location,note,disabled FROM devices WHERE id=?')
        .get(result.lastInsertRowid);
      return reply.code(201).send({ device });
    } catch (error) {
      const failure = error as { code?: string; message?: string };
      const duplicateCode = failure.code === 'SQLITE_CONSTRAINT_UNIQUE'
        || (failure.code === 'ERR_SQLITE_ERROR' && failure.message?.includes('UNIQUE constraint failed: devices.code'));
      if (duplicateCode) return reply.code(409).send({ message: '设备编号已存在' });
      throw error;
    }
  });
  app.put('/api/admin/devices/:id', async (request, reply) => {
    if (request.currentUser?.role !== 'admin') return reply.code(403).send({ message: '没有权限访问此内容' });
    const valid = validateDeviceInput(request.body, false);
    if (!valid.value) return reply.code(400).send({ message: valid.message });
    const id = Number((request.params as { id: string }).id);
    if (!Number.isSafeInteger(id) || id < 1) return reply.code(400).send({ message: '设备编号无效' });
    const d = valid.value;
    const result = db.prepare('UPDATE devices SET name=?,category=?,location=?,note=? WHERE id=?')
      .run(d.name, d.category, d.location, d.note, id);
    if (!result.changes) return reply.code(404).send({ message: '设备不存在' });
    return { device: db.prepare('SELECT id,code,name,category,location,note,disabled FROM devices WHERE id=?').get(id) };
  });
  for (const [action, disabled] of [['disable', 1], ['enable', 0]] as const) app.post(`/api/admin/devices/:id/${action}`, async (request, reply) => {
    if (request.currentUser?.role !== 'admin') return reply.code(403).send({ message: '没有权限访问此内容' });
    const id = Number((request.params as { id: string }).id);
    if (!Number.isSafeInteger(id) || id < 1) return reply.code(400).send({ message: '设备编号无效' });
    db.exec('BEGIN IMMEDIATE');
    try {
      const device = db.prepare('SELECT id FROM devices WHERE id=?').get(id);
      if (!device) {
        db.exec('ROLLBACK');
        return reply.code(404).send({ message: '设备不存在' });
      }
      if (disabled === 1 && db.prepare(
        "SELECT 1 FROM loans WHERE device_id=? AND status IN ('pending','borrowed') LIMIT 1"
      ).get(id)) {
        db.exec('ROLLBACK');
        return reply.code(409).send({ message: '设备有待审批或借出中的借用记录，无法停用' });
      }
      db.prepare('UPDATE devices SET disabled=? WHERE id=?').run(disabled, id);
      db.exec('COMMIT');
      return { ok: true };
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  });

  registerLoanRoutes(app, db, clock);

  app.setNotFoundHandler((request, reply) => {
    let decodedPath = '';
    try { decodedPath = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname); } catch { /* respond with the generic page error */ }
    if (decodedPath.startsWith('/api/')) return reply.code(404).send({ message: '接口不存在' });
    return reply.code(404).send({ message: '页面不存在' });
  });
  app.setErrorHandler((error, request, reply) => {
    const knownError = error instanceof Error ? error as Error & { statusCode?: number; code?: string } : undefined;
    if (knownError?.statusCode !== undefined && knownError.statusCode >= 400 && knownError.statusCode < 500) {
      return reply.code(400).send({ message: '请求参数无效或超出长度限制' });
    }
    request.log.error({ statusCode: knownError?.statusCode }, 'Request failed');
    return reply.code(500).send({ message: '服务器发生错误' });
  });
  return app;
}

export async function startServer(db: DatabaseSync, port = 3001, host = '127.0.0.1') {
  const app = buildApp(db);
  await app.listen({ port, host });
  return app;
}

if (process.argv[1]?.replaceAll('\\', '/').endsWith('/src/server.ts')) {
  const db = openDatabase();
  initializeSchema(db);
  const app = await startServer(db);
  const shutdown = async () => { await app.close(); db.close(); };
  process.once('SIGINT', () => void shutdown());
  process.once('SIGTERM', () => void shutdown());
}
