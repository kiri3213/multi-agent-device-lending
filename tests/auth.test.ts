import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { PassThrough } from 'node:stream';
import type { DatabaseSync } from 'node:sqlite';
import { openDatabase, initializeSchema } from '../src/db.js';
import { hashPassword, SESSION_TTL_SECONDS, tokenDigest } from '../src/auth.js';
import { buildApp } from '../src/server.js';
import type { FastifyServerOptions } from 'fastify';

const folders: string[] = [];
const databases: DatabaseSync[] = [];
async function setup(logger?: FastifyServerOptions['logger']) {
  const folder = mkdtempSync(join(tmpdir(), 'device-auth-test-'));
  folders.push(folder);
  const db = openDatabase(join(folder, 'test.sqlite'));
  databases.push(db);
  initializeSchema(db);
  for (const item of [
    { username: 'employee', name: '员工甲', role: 'employee', password: 'Employee123!' },
    { username: 'admin', name: '管理员乙', role: 'admin', password: 'Admin123!' }
  ]) {
    const credential = await hashPassword(item.password);
    db.prepare('INSERT INTO users(username,name,role,password_salt,password_hash) VALUES(?,?,?,?,?)')
      .run(item.username, item.name, item.role, credential.salt, credential.hash);
  }
  return { db, app: buildApp(db, logger) };
}

afterEach(() => {
  for (const db of databases.splice(0)) db.close();
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

describe('认证与权限接口', () => {
  it('员工和管理员可以登录，响应不含凭据字段', async () => {
    const { app } = await setup();
    for (const account of [{ username: 'employee', name: '员工甲' }, { username: 'admin', name: '管理员乙' }]) {
      const response = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username: account.username, password: account.username === 'admin' ? 'Admin123!' : 'Employee123!' } });
      expect(response.statusCode).toBe(200);
      expect(response.json().user).toMatchObject({ username: account.username, name: account.name });
      expect(response.json()).not.toHaveProperty('password_hash');
      expect(response.headers['set-cookie']).toContain('HttpOnly');
      expect(response.headers['set-cookie']).toContain('SameSite=Strict');
      expect(response.headers['set-cookie']).not.toContain('Secure');
    }
    await app.close();
  });

  it('未知账号和错误密码的响应完全相同', async () => {
    const { app } = await setup();
    const wrong = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username: 'employee', password: 'wrong-pass' } });
    const unknown = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username: 'missing', password: 'wrong-pass' } });
    expect([wrong.statusCode, wrong.body]).toEqual([unknown.statusCode, unknown.body]);
    expect(wrong.statusCode).toBe(401);
    await app.close();
  });

  it('拒绝缺失、类型错误和超长参数并返回中文 400', async () => {
    const { app } = await setup();
    app.get('/api/test-failure', async () => { throw new Error('internal exception details'); });
    for (const payload of [{}, { username: 22, password: 'x' }, { username: 'x', password: null }, { username: 'a'.repeat(65), password: 'x' }, { username: 'a', password: 'x'.repeat(257) }]) {
      const response = await app.inject({ method: 'POST', url: '/api/auth/login', payload });
      expect(response.statusCode).toBe(400);
      expect(response.json().message).toMatch(/[\u4e00-\u9fff]/);
      expect(response.body).not.toContain('stack');
    }
    const invalidJson = await app.inject({ method: 'POST', url: '/api/auth/login', headers: { 'content-type': 'application/json' }, payload: '{bad' });
    expect(invalidJson.statusCode).toBe(400);
    const emptyJson = await app.inject({ method: 'POST', url: '/api/auth/login', headers: { 'content-type': 'application/json' }, payload: '' });
    expect(emptyJson.statusCode).toBe(400);
    expect(emptyJson.json().message).toMatch(/[\u4e00-\u9fff]/);
    const formBody = await app.inject({ method: 'POST', url: '/api/auth/login', headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: 'username=employee&password=Employee123%21' });
    expect(formBody.statusCode).toBe(400);
    expect(formBody.json().message).toMatch(/[\u4e00-\u9fff]/);
    const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username: 'employee', password: 'Employee123!' } });
    const cookie = String(login.headers['set-cookie']).split(';')[0];
    const failure = await app.inject({ url: '/api/test-failure', headers: { cookie } });
    expect(failure.statusCode).toBe(500);
    expect(failure.json()).toEqual({ message: '服务器发生错误' });
    expect(failure.body).not.toContain('internal exception details');
    await app.close();
  });

  it('按匹配路由默认拒绝匿名访问，包含编码路径和遗漏权限的新接口', async () => {
    const { app } = await setup();
    app.get('/api/future', async () => ({ private: 'secret data' }));
    expect((await app.inject({ url: '/api/auth/me' })).statusCode).toBe(401);
    expect((await app.inject({ url: '/%61pi/auth/me' })).statusCode).toBe(401);
    const encodedFuture = await app.inject({ url: '/%61pi/future' });
    expect(encodedFuture.statusCode).toBe(401);
    expect(encodedFuture.body).not.toContain('secret data');
    const missingQueryBody = await app.inject({ method: 'POST', url: '/api/auth/login?a=1' });
    expect(missingQueryBody.statusCode).toBe(400);
    expect(missingQueryBody.json().message).toMatch(/[\u4e00-\u9fff]/);
    const queryLogin = await app.inject({ method: 'POST', url: '/api/auth/login?a=1', payload: { username: 'employee', password: 'Employee123!' } });
    expect(queryLogin.statusCode).toBe(200);
    await app.close();
  });

  it('对各接口执行匿名、员工、管理员权限检查', async () => {
    const { app } = await setup();
    expect((await app.inject({ url: '/api/auth/me' })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/api/auth/logout' })).statusCode).toBe(401);
    expect((await app.inject({ url: '/api/admin/users' })).statusCode).toBe(401);
    const employeeLogin = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username: 'employee', password: 'Employee123!' } });
    const employeeCookie = String(employeeLogin.headers['set-cookie']).split(';')[0];
    expect((await app.inject({ url: '/api/auth/me', headers: { cookie: employeeCookie } })).statusCode).toBe(200);
    expect((await app.inject({ url: '/api/admin/users', headers: { cookie: employeeCookie } })).statusCode).toBe(403);
    const adminLogin = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username: 'admin', password: 'Admin123!' } });
    const adminCookie = String(adminLogin.headers['set-cookie']).split(';')[0];
    const users = await app.inject({ url: '/api/admin/users', headers: { cookie: adminCookie } });
    expect(users.statusCode).toBe(200);
    expect(users.body).not.toContain('password_hash');
    await app.close();
  });

  it('退出使旧 cookie 失效，伪造和过期会话都被拒绝', async () => {
    const { app, db } = await setup();
    const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username: 'employee', password: 'Employee123!' } });
    const cookie = String(login.headers['set-cookie']).split(';')[0];
    const token = decodeURIComponent(cookie.slice(cookie.indexOf('=') + 1));
    expect((await app.inject({ url: '/api/auth/me', headers: { cookie } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'POST', url: '/api/auth/logout', headers: { cookie } })).statusCode).toBe(200);
    expect((await app.inject({ url: '/api/auth/me', headers: { cookie } })).statusCode).toBe(401);
    expect((await app.inject({ url: '/api/auth/me', headers: { cookie: 'device_session=fake-token' } })).statusCode).toBe(401);
    const another = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username: 'employee', password: 'Employee123!' } });
    const freshCookie = String(another.headers['set-cookie']).split(';')[0];
    db.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?').run(Date.now() - 1, tokenDigest(decodeURIComponent(freshCookie.slice(freshCookie.indexOf('=') + 1))));
    expect((await app.inject({ url: '/api/auth/me', headers: { cookie: freshCookie } })).statusCode).toBe(401);
    expect((db.prepare('SELECT count(*) AS count FROM sessions WHERE token_hash = ?').get(tokenDigest(decodeURIComponent(freshCookie.slice(freshCookie.indexOf('=') + 1)))) as { count: number }).count).toBe(1);
    expect((await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username: 'employee', password: 'Employee123!' } })).statusCode).toBe(200);
    expect((db.prepare('SELECT count(*) AS count FROM sessions WHERE token_hash = ?').get(tokenDigest(decodeURIComponent(freshCookie.slice(freshCookie.indexOf('=') + 1)))) as { count: number }).count).toBe(0);
    expect(SESSION_TTL_SECONDS).toBeGreaterThan(0);
    await app.close();
  });

  it('真正运行假账号初始化脚本两次，账号数量正确且已有数据不变', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'device-schema-test-'));
    folders.push(folder);
    const db = openDatabase(join(folder, 'test.sqlite'));
    databases.push(db);
    initializeSchema(db); initializeSchema(db);
    const adminPassword = await hashPassword('ExistingAdmin123!');
    db.prepare('INSERT INTO users(username,name,role,password_salt,password_hash) VALUES(?,?,?,?,?)')
      .run('admin', '保留的管理员名称', 'admin', adminPassword.salt, adminPassword.hash);
    const existingAdmin = db.prepare("SELECT username, name, role, password_salt, password_hash FROM users WHERE username='admin'").get();
    db.close();
    const trackedIndex = databases.findIndex(item => item === db);
    if (trackedIndex !== -1) databases.splice(trackedIndex, 1);
    const script = join(process.cwd(), 'scripts', 'seed.ts');
    for (let iteration = 0; iteration < 2; iteration++) {
      const result = spawnSync(process.execPath, ['--import', 'tsx', script], {
        cwd: process.cwd(), encoding: 'utf8',
        env: { ...process.env, DATABASE_PATH: join(folder, 'test.sqlite') }
      });
      expect({ status: result.status, error: result.error?.message }).toEqual({ status: 0, error: undefined });
    }
    const seededDb = openDatabase(join(folder, 'test.sqlite'));
    databases.push(seededDb);
    expect((seededDb.prepare('SELECT count(*) AS count FROM users').get() as { count: number }).count).toBe(2);
    expect(seededDb.prepare("SELECT username, name, role, password_salt, password_hash FROM users WHERE username='admin'").get()).toEqual(existingAdmin);
    expect(seededDb.prepare("SELECT role FROM users WHERE username='employee'").get()).toEqual({ role: 'employee' });
  });

  it('捕获真实登录和服务端异常日志，确认不含密码、哈希或会话令牌', async () => {
    const stream = new PassThrough();
    let logOutput = '';
    stream.on('data', chunk => { logOutput += chunk.toString(); });
    const { app, db } = await setup({ level: 'info', stream });
    app.get('/api/test-logged-failure', async () => { throw new Error('internal-log-secret'); });
    const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username: 'employee', password: 'Employee123!' } });
    const cookie = String(login.headers['set-cookie']).split(';')[0];
    const token = decodeURIComponent(cookie.slice(cookie.indexOf('=') + 1));
    const passwordHash = (db.prepare("SELECT password_hash FROM users WHERE username='employee'").get() as { password_hash: string }).password_hash;
    const failure = await app.inject({ url: '/api/test-logged-failure', headers: { cookie } });
    expect(failure.statusCode).toBe(500);
    expect((await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username: 'missing', password: 'LoginAttemptSecret!' } })).statusCode).toBe(401);
    await new Promise<void>(resolve => setImmediate(resolve));
    expect(logOutput).toContain('Login succeeded');
    expect(logOutput).toContain('Request failed');
    for (const secret of ['Employee123!', 'LoginAttemptSecret!', passwordHash, token, 'internal-log-secret']) expect(logOutput).not.toContain(secret);
    await app.close();
    stream.end();
  });
});
