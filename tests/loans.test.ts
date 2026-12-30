import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import type { DatabaseSync } from 'node:sqlite';
import { openDatabase, initializeSchema } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { buildApp } from '../src/server.js';

const databases: DatabaseSync[] = [];
const folders: string[] = [];

async function setup(initialTime = new Date(2026, 1, 28, 1, 30)) {
  const folder = mkdtempSync(join(tmpdir(), 'office-loans-'));
  folders.push(folder);
  const db = openDatabase(join(folder, 'loans.sqlite'));
  databases.push(db);
  initializeSchema(db);

  for (const account of [
    { username: 'mei', name: '林小雨', role: 'employee' },
    { username: 'an', name: '陈安', role: 'employee' },
    { username: 'admin', name: '周管理员', role: 'admin' }
  ]) {
    const credentials = await hashPassword('OfficePass123!');
    db.prepare('INSERT INTO users(username,name,role,password_salt,password_hash) VALUES(?,?,?,?,?)')
      .run(account.username, account.name, account.role, credentials.salt, credentials.hash);
  }

  const device = db.prepare(
    "INSERT INTO devices(code,name,category) VALUES('OFFICE-LOAN-1','会议室演示电脑','电脑')"
  ).run();
  let now = new Date(initialTime);
  const app = buildApp(db, false, () => new Date(now));
  const login = async (username: string) => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username, password: 'OfficePass123!' }
    });
    return String(response.headers['set-cookie']).split(';')[0];
  };

  return {
    db,
    app,
    deviceId: Number(device.lastInsertRowid),
    login,
    setNow: (date: Date) => { now = new Date(date); }
  };
}

async function apply(
  app: Awaited<ReturnType<typeof setup>>['app'],
  cookie: string,
  deviceId: number,
  dueDate = '2026-03-01',
  purpose = '部门会议演示'
) {
  return app.inject({
    method: 'POST',
    url: '/api/loans',
    headers: { cookie },
    payload: { deviceId, purpose, dueDate }
  });
}

afterEach(() => {
  for (const db of databases.splice(0)) db.close();
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

describe('借用申请与管理接口', () => {
  it('所有借用路由匿名为 401，角色错误为 403 且数据不变', async () => {
    const { app, deviceId, login, db } = await setup();
    const employee = await login('mei');
    const admin = await login('admin');
    const created = await apply(app, employee, deviceId);
    const loanId = created.json().loan.id as number;
    const routes = [
      ['POST', '/api/loans', { deviceId, purpose: '市场会议', dueDate: '2026-03-01' }],
      ['GET', '/api/loans', undefined],
      ['POST', `/api/loans/${loanId}/cancel`, undefined],
      ['GET', '/api/admin/loans', undefined],
      ['POST', `/api/admin/loans/${loanId}/approve`, undefined],
      ['POST', `/api/admin/loans/${loanId}/reject`, { reason: '计划调整' }],
      ['POST', `/api/admin/loans/${loanId}/return`, undefined]
    ] as const;

    for (const [method, url, payload] of routes) {
      const response = await app.inject({ method, url, ...(payload ? { payload } : {}) });
      expect(response.statusCode, `${method} ${url}`).toBe(401);
    }
    for (const [method, url, payload] of routes) {
      const cookie = url.startsWith('/api/admin/') ? employee : admin;
      const response = await app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });
      expect(response.statusCode, `${method} ${url}`).toBe(403);
    }
    expect(db.prepare('SELECT status FROM loans WHERE id=?').get(loanId)).toEqual({ status: 'pending' });
    await app.close();
  });

  it('只返回本人记录，撤回他人记录为 404', async () => {
    const { app, deviceId, login } = await setup();
    const mei = await login('mei');
    const chen = await login('an');
    const created = await apply(app, mei, deviceId, '2026-03-01', '员工甲会议室演示');
    const loanId = created.json().loan.id as number;
    const otherView = await app.inject({ url: '/api/loans', headers: { cookie: chen } });
    expect(otherView.json().loans).toEqual([]);
    expect((await app.inject({
      method: 'POST', url: `/api/loans/${loanId}/cancel`, headers: { cookie: chen }
    })).statusCode).toBe(404);
    const ownView = await app.inject({ url: '/api/loans', headers: { cookie: mei } });
    expect(JSON.stringify(ownView.json())).toContain('员工甲会议室演示');
    expect(JSON.stringify(ownView.json())).not.toContain('陈安');
    await app.close();
  });

  it('校验用途、日期及拒绝原因的缺失、类型、长度和日历范围', async () => {
    const { app, deviceId, login } = await setup();
    const employee = await login('mei');
    const admin = await login('admin');
    const invalidBodies: unknown[] = [
      { deviceId, dueDate: '2026-03-01' },
      { deviceId, purpose: 22, dueDate: '2026-03-01' },
      { deviceId, purpose: 'x'.repeat(201), dueDate: '2026-03-01' },
      { deviceId, purpose: '会议室演示', dueDate: null },
      { deviceId, purpose: '会议室演示', dueDate: 20260301 },
      { deviceId, purpose: '会议室演示', dueDate: '2026-02-30' },
      { deviceId, purpose: '会议室演示', dueDate: '2026-02-27' },
      { deviceId, purpose: '会议室演示', dueDate: '2026-03-31' }
    ];
    for (const payload of invalidBodies) {
      const response = await app.inject({
        method: 'POST', url: '/api/loans', headers: { cookie: employee },
        payload: payload as Record<string, unknown>
      });
      expect(response.statusCode).toBe(400);
      expect(response.json().message).toMatch(/[\u4e00-\u9fff]/);
    }
    const pending = await apply(app, employee, deviceId);
    const loanId = pending.json().loan.id as number;
    for (const reason of [undefined, 1, 'x'.repeat(201)]) {
      const response = await app.inject({
        method: 'POST', url: `/api/admin/loans/${loanId}/reject`, headers: { cookie: admin },
        payload: reason === undefined ? {} : { reason }
      });
      expect(response.statusCode).toBe(400);
    }
    await app.close();
  });

  it('日期按服务器本地日历日验证今天、第 30 天、跨月及闰年', async () => {
    const { app, deviceId, login, db, setNow } = await setup(new Date(2026, 1, 28, 1, 15));
    const employee = await login('mei');
    const input = (dueDate: string) => apply(app, employee, deviceId, dueDate);
    expect((await input('2026-02-28')).statusCode).toBe(201);
    db.prepare("UPDATE loans SET status='rejected' WHERE status='pending'").run();
    expect((await input('2026-03-30')).statusCode).toBe(201);
    db.prepare("UPDATE loans SET status='rejected' WHERE status='pending'").run();
    expect((await input('2026-03-31')).statusCode).toBe(400);
    setNow(new Date(2024, 1, 29, 2, 5));
    const leapDevice = db.prepare("INSERT INTO devices(code,name,category) VALUES('OFFICE-LEAP','闰年会议室电脑','电脑')").run();
    const leap = await apply(app, employee, Number(leapDevice.lastInsertRowid), '2024-03-30', '闰年会议设备演示');
    expect(leap.statusCode).toBe(201);
    await app.close();
  });

  it('两人并发申请仅一人成功，拒绝或撤回后设备可再次由他人申请', async () => {
    const { app, deviceId, login, db } = await setup();
    const mei = await login('mei');
    const chen = await login('an');
    const admin = await login('admin');
    const responses = await Promise.all([
      apply(app, mei, deviceId, '2026-03-01', '员工甲会议用途'),
      apply(app, chen, deviceId, '2026-03-01', '员工乙盘点用途')
    ]);
    expect(responses.map(response => response.statusCode).sort()).toEqual([201, 409]);
    const loanId = responses.find(response => response.statusCode === 201)!.json().loan.id as number;
    expect((await app.inject({
      method: 'POST', url: `/api/admin/loans/${loanId}/reject`, headers: { cookie: admin },
      payload: { reason: '部门会议计划调整' }
    })).statusCode).toBe(200);
    const nextEmployee = responses[0].statusCode === 201 ? chen : mei;
    expect((await apply(app, nextEmployee, deviceId, '2026-03-02', '重新申请办公设备')).statusCode).toBe(201);
    expect((db.prepare('SELECT count(*) AS total FROM loans').get() as { total: number }).total).toBe(2);
    await app.close();
  });

  it('审批与撤回并发只有一个生效；撤回后其他员工能申请', async () => {
    const { app, deviceId, login, db } = await setup();
    const mei = await login('mei');
    const chen = await login('an');
    const admin = await login('admin');
    const created = await apply(app, mei, deviceId);
    const loanId = created.json().loan.id as number;
    const [approved, cancelled] = await Promise.all([
      app.inject({ method: 'POST', url: `/api/admin/loans/${loanId}/approve`, headers: { cookie: admin } }),
      app.inject({ method: 'POST', url: `/api/loans/${loanId}/cancel`, headers: { cookie: mei } })
    ]);
    expect([approved.statusCode, cancelled.statusCode].sort()).toEqual([200, 409]);
    const status = (db.prepare('SELECT status FROM loans WHERE id=?').get(loanId) as { status: string }).status;
    if (status === 'cancelled') {
      expect((await apply(app, chen, deviceId, '2026-03-02', '员工乙继续申请')).statusCode).toBe(201);
    }
    await app.close();
  });

  it('申请与停用并发后不会留下停用设备的活动借用', async () => {
    const { app, deviceId, login, db } = await setup();
    const employee = await login('mei');
    const admin = await login('admin');
    const [created, disabled] = await Promise.all([
      apply(app, employee, deviceId),
      app.inject({ method: 'POST', url: `/api/admin/devices/${deviceId}/disable`, headers: { cookie: admin } })
    ]);
    const state = db.prepare(`
      SELECT d.disabled, l.status FROM devices d LEFT JOIN loans l ON l.device_id=d.id
      WHERE d.id=? AND l.status IN ('pending','borrowed')
    `).get(deviceId) as { disabled: number; status: string } | undefined;
    expect(state?.disabled === 1).toBe(false);
    if (created.statusCode === 201) expect(disabled.statusCode).toBe(409);
    else expect(disabled.statusCode).toBe(200);
    await app.close();
  });

  it('逾期筛选以本地日历日判定，归还后移出逾期列表', async () => {
    const { app, deviceId, login, db, setNow } = await setup(new Date(2026, 1, 28, 1));
    const employee = await login('mei');
    const admin = await login('admin');
    const dueToday = await apply(app, employee, deviceId, '2026-02-28', '当天到期设备借用');
    const loanId = dueToday.json().loan.id as number;
    const borrowed = db.prepare("UPDATE loans SET status='borrowed' WHERE id=?").run(loanId);
    expect(borrowed.changes).toBe(1);
    const sameDay = await app.inject({ url: '/api/loans?status=overdue', headers: { cookie: employee } });
    expect(sameDay.json().total).toBe(0);
    setNow(new Date(2026, 2, 1, 1, 1));
    const nextDay = await app.inject({ url: '/api/loans?status=overdue', headers: { cookie: employee } });
    expect(nextDay.json().total).toBe(1);
    await app.inject({ method: 'POST', url: `/api/admin/loans/${loanId}/return`, headers: { cookie: admin } });
    const returned = await app.inject({ url: '/api/loans?status=overdue', headers: { cookie: employee } });
    expect(returned.json().total).toBe(0);
    await app.close();
  });

  it('设备状态筛选总数与状态字段一致，并阻止停用活动设备', async () => {
    const { app, deviceId, login, db } = await setup();
    const employee = await login('mei');
    const admin = await login('admin');
    const available = await app.inject({ url: '/api/devices?status=available', headers: { cookie: employee } });
    expect(available.json().total).toBe(1);
    const created = await apply(app, employee, deviceId);
    const pending = await app.inject({ url: '/api/devices?status=pending', headers: { cookie: employee } });
    expect(pending.json().devices[0].loanStatus).toBe('pending');
    expect(pending.json().total).toBe(1);
    const blocked = await app.inject({ method: 'POST', url: `/api/admin/devices/${deviceId}/disable`, headers: { cookie: admin } });
    expect(blocked.statusCode).toBe(409);
    expect((db.prepare('SELECT status FROM loans WHERE id=?').get(created.json().loan.id) as { status: string }).status).toBe('pending');
    const loanId = created.json().loan.id as number;
    expect((await app.inject({
      method: 'POST', url: `/api/admin/loans/${loanId}/approve`, headers: { cookie: admin }
    })).statusCode).toBe(200);
    const borrowed = await app.inject({ url: '/api/devices?status=borrowed', headers: { cookie: employee } });
    expect(borrowed.json().total).toBe(1);
    expect(borrowed.json().devices[0].loanStatus).toBe('borrowed');
    expect((await app.inject({
      method: 'POST', url: `/api/admin/loans/${loanId}/return`, headers: { cookie: admin }
    })).statusCode).toBe(200);
    expect((await app.inject({ url: '/api/devices?status=available', headers: { cookie: employee } })).json().total).toBe(1);
    expect((await app.inject({
      method: 'POST', url: `/api/admin/devices/${deviceId}/disable`, headers: { cookie: admin }
    })).statusCode).toBe(200);
    const disabled = await app.inject({ url: '/api/devices?status=disabled', headers: { cookie: admin } });
    expect(disabled.json().total).toBe(1);
    expect((await app.inject({ url: '/api/devices?status=disabled', headers: { cookie: employee } })).json().total).toBe(0);
    await app.close();
  });

  it('旧数据库执行 init 和 seed 两次后账号设备不变且只有四条示例借用', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'office-loan-seed-'));
    folders.push(folder);
    const databasePath = join(folder, 'legacy.sqlite');
    const db = openDatabase(databasePath);
    databases.push(db);
    db.exec(`
      CREATE TABLE users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        role TEXT NOT NULL CHECK(role IN ('employee','admin')),
        password_salt TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE devices (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT NOT NULL UNIQUE COLLATE NOCASE,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        location TEXT NOT NULL DEFAULT '',
        note TEXT NOT NULL DEFAULT '',
        disabled INTEGER NOT NULL DEFAULT 0 CHECK(disabled IN (0,1)),
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);
    db.prepare("INSERT INTO users(username,name,role,password_salt,password_hash) VALUES('legacy','旧账号管理员','admin','s','h')").run();
    const seedDevices = JSON.parse(readFileSync(join(process.cwd(), 'scripts/seed-data/devices.json'), 'utf8')) as Array<{
      code: string; name: string; category: string; location?: string; note?: string; disabled?: boolean;
    }>;
    for (const device of seedDevices) {
      db.prepare('INSERT INTO devices(code,name,category,location,note,disabled) VALUES(?,?,?,?,?,?)')
        .run(device.code, device.name, device.category, device.location || '', device.note || '', device.disabled ? 1 : 0);
    }
    const beforeUsers = (db.prepare('SELECT count(*) AS count FROM users').get() as { count: number }).count;
    const beforeDevices = (db.prepare('SELECT count(*) AS count FROM devices').get() as { count: number }).count;
    db.close();
    databases.splice(databases.indexOf(db), 1);
    const script = (name: string) => spawnSync(process.execPath, ['--import', 'tsx', join(process.cwd(), 'scripts', name)], {
      cwd: process.cwd(), encoding: 'utf8', env: { ...process.env, DATABASE_PATH: databasePath }
    });
    expect(script('init-db.ts').status).toBe(0);
    expect(script('seed.ts').status).toBe(0);
    expect(script('init-db.ts').status).toBe(0);
    expect(script('seed.ts').status).toBe(0);
    const migrated = openDatabase(databasePath);
    databases.push(migrated);
    expect((migrated.prepare('SELECT count(*) AS count FROM users').get() as { count: number }).count).toBe(beforeUsers + 2);
    expect((migrated.prepare('SELECT count(*) AS count FROM devices').get() as { count: number }).count).toBe(beforeDevices);
    expect((migrated.prepare('SELECT count(*) AS count FROM loans').get() as { count: number }).count).toBe(4);
    const seededLoans = migrated.prepare(`
      SELECT purpose, requested_at, handled_at, returned_at, due_date FROM loans
    `).all() as Array<{
      purpose: string;
      requested_at: string;
      handled_at: string | null;
      returned_at: string | null;
      due_date: string;
    }>;
    const seededNow = Date.now();
    for (const loan of seededLoans) {
      expect(loan.requested_at.endsWith('Z')).toBe(true);
      expect(Date.parse(loan.requested_at)).toBeLessThan(seededNow);
      expect(/^\d{4}-\d{2}-\d{2}$/.test(loan.due_date)).toBe(true);
      for (const timestamp of [loan.handled_at, loan.returned_at]) {
        if (!timestamp) continue;
        expect(timestamp.endsWith('Z')).toBe(true);
        expect(Date.parse(timestamp)).toBeLessThan(seededNow);
      }
    }
    expect(seededLoans.some(loan => loan.purpose === '新员工入职培训演示')).toBe(true);
    for (const [status, count] of [['pending', 1], ['borrowed', 2], ['returned', 1]] as const) {
      expect((migrated.prepare('SELECT count(*) AS count FROM loans WHERE status=?').get(status) as { count: number }).count).toBe(count);
    }
    const overdueCount = migrated.prepare(`
      SELECT count(*) AS count FROM loans
      WHERE status='borrowed' AND due_date < date('now','localtime')
    `).get() as { count: number };
    expect(overdueCount.count).toBe(1);
    const disabledLoanCount = migrated.prepare(`
      SELECT count(*) AS count FROM loans l
      JOIN devices d ON d.id=l.device_id WHERE d.disabled=1
    `).get() as { count: number };
    expect(disabledLoanCount.count).toBe(0);
    const overdue = migrated.prepare(`
      SELECT requested_at, due_date FROM loans
      WHERE status='borrowed' AND due_date < date('now','localtime')
    `).get() as { requested_at: string; due_date: string };
    expect(overdue.requested_at.slice(0, 10) < overdue.due_date).toBe(true);
  });
});
