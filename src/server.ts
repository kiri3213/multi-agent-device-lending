import Fastify, { type FastifyServerOptions } from 'fastify';
import cookie from '@fastify/cookie';
import type { DatabaseSync } from 'node:sqlite';
import { openDatabase, initializeSchema } from './db.js';
import { COOKIE_NAME, SESSION_TTL_SECONDS, createSession, findSessionUser, findUser, hashPassword, publicUser, tokenDigest, verifyPassword, type PublicUser } from './auth.js';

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

export function buildApp(db: DatabaseSync, logger: FastifyServerOptions['logger'] = false) {
  const app = Fastify({ logger, bodyLimit: 8192 });
  app.register(cookie);

  app.addHook('onRequest', async (request, reply) => {
    const matchedRoute = request.routeOptions.url;
    let decodedPath = '';
    try { decodedPath = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname); } catch { /* malformed paths are handled as non-public below */ }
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
    const valid = user ? await verifyPassword(validated.value.password, user.password_salt, user.password_hash) : await verifyPassword(validated.value.password, fake.salt, fake.hash);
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
