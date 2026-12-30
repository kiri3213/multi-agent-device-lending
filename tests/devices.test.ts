import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import type { DatabaseSync } from 'node:sqlite';
import { openDatabase, initializeSchema } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { buildApp } from '../src/server.js';

const folders: string[] = [];
const databases: DatabaseSync[] = [];

async function setup() {
  const folder = mkdtempSync(join(tmpdir(), 'phase2-devices-'));
  folders.push(folder);
  const db = openDatabase(join(folder, 'test.sqlite'));
  databases.push(db);
  initializeSchema(db);
  for (const account of [
    { username: 'employee', role: 'employee', password: 'Employee123!' },
    { username: 'admin', role: 'admin', password: 'Admin123!' }
  ]) {
    const credentials = await hashPassword(account.password);
    db.prepare('INSERT INTO users(username,name,role,password_salt,password_hash) VALUES(?,?,?,?,?)')
      .run(account.username, account.username, account.role, credentials.salt, credentials.hash);
  }
  const app = buildApp(db);
  async function login(username: string, password: string) {
    const response = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username, password } });
    return String(response.headers['set-cookie']).split(';')[0];
  }
  return { folder, db, app, login };
}

afterEach(() => {
  for (const db of databases.splice(0)) db.close();
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

describe('设备接口', () => {
  it('拒绝匿名设备请求，并确保员工的管理操作不改数据', async () => {
    const { app, db, login } = await setup();
    const routes = [
      ['GET', '/api/devices'],
      ['POST', '/api/admin/devices'],
      ['PUT', '/api/admin/devices/1'],
      ['POST', '/api/admin/devices/1/disable'],
      ['POST', '/api/admin/devices/1/enable']
    ] as const;
    for (const [method, url] of routes) {
      const response = await app.inject({ method, url, payload: { code: 'A', name: '会议室设备', category: '其他' } });
      expect(response.statusCode).toBe(401);
    }
    const employeeCookie = await login('employee', 'Employee123!');
    for (const [method, url] of routes.slice(1)) {
      const response = await app.inject({
        method,
        url,
        headers: { cookie: employeeCookie },
        payload: { code: 'A', name: '会议室设备', category: '其他' }
      });
      expect(response.statusCode).toBe(403);
    }
    expect((db.prepare('SELECT count(*) AS count FROM devices').get() as { count: number }).count).toBe(0);
    await app.close();
  });

  it('员工看不到停用设备，管理员可以筛选并重复切换状态', async () => {
    const { app, login } = await setup();
    const adminCookie = await login('admin', 'Admin123!');
    const employeeCookie = await login('employee', 'Employee123!');
    const created = await app.inject({
      method: 'POST',
      url: '/api/admin/devices',
      headers: { cookie: adminCookie },
      payload: { code: 'CAM-1', name: '会议室相机', category: '相机' }
    });
    const id = created.json().device.id as number;
    expect(created.statusCode).toBe(201);
    for (let i = 0; i < 2; i++) {
      const response = await app.inject({ method: 'POST', url: `/api/admin/devices/${id}/disable`, headers: { cookie: adminCookie } });
      expect(response.statusCode).toBe(200);
    }
    const employeeList = await app.inject({ url: '/api/devices?status=disabled', headers: { cookie: employeeCookie } });
    expect(employeeList.json()).toMatchObject({ devices: [], total: 0 });
    const disabledList = await app.inject({ url: '/api/devices?status=disabled', headers: { cookie: adminCookie } });
    expect(disabledList.json()).toMatchObject({ total: 1 });
    for (let i = 0; i < 2; i++) {
      const response = await app.inject({ method: 'POST', url: `/api/admin/devices/${id}/enable`, headers: { cookie: adminCookie } });
      expect(response.statusCode).toBe(200);
    }
    const missing = await app.inject({ method: 'POST', url: '/api/admin/devices/999/enable', headers: { cookie: adminCookie } });
    expect(missing.statusCode).toBe(404);
    await app.close();
  });

  it('重复编号并发创建时只创建一次并返回 201 与 409', async () => {
    const { app, login } = await setup();
    const cookie = await login('admin', 'Admin123!');
    const payload = { code: 'OFFICE-PAIR-1', name: '会议室电脑', category: '电脑' };
    const responses = await Promise.all([1, 2].map(() => app.inject({
      method: 'POST',
      url: '/api/admin/devices',
      headers: { cookie },
      payload
    })));
    expect(responses.map(response => response.statusCode).sort()).toEqual([201, 409]);
    await app.close();
  });

  it('每页返回 12 条，13 条记录可翻到最后一页', async () => {
    const { app, login } = await setup();
    const cookie = await login('admin', 'Admin123!');
    for (let i = 1; i <= 12; i++) {
      const response = await app.inject({
        method: 'POST',
        url: '/api/admin/devices',
        headers: { cookie },
        payload: { code: `OFFICE-${i}`, name: `办公设备${i}`, category: '其他' }
      });
      expect(response.statusCode).toBe(201);
    }
    const exactlyTwelve = await app.inject({ url: '/api/devices?page=1', headers: { cookie } });
    expect(exactlyTwelve.json()).toMatchObject({ total: 12, page: 1, pageSize: 12 });
    expect(exactlyTwelve.json().devices).toHaveLength(12);
    const thirteenth = await app.inject({
      method: 'POST',
      url: '/api/admin/devices',
      headers: { cookie },
      payload: { code: 'OFFICE-13', name: '办公设备13', category: '其他' }
    });
    expect(thirteenth.statusCode).toBe(201);
    const first = await app.inject({ url: '/api/devices?page=1', headers: { cookie } });
    const second = await app.inject({ url: '/api/devices?page=2', headers: { cookie } });
    expect(first.json()).toMatchObject({ total: 13, page: 1, pageSize: 12 });
    expect(first.json().devices).toHaveLength(12);
    expect(second.json()).toMatchObject({ total: 13, page: 2, pageSize: 12 });
    expect(second.json().devices).toHaveLength(1);
    await app.close();
  });

  it('导入数据有无效行时整个设备导入事务回滚', async () => {
    const { folder } = await setup();
    const dataPath = join(folder, 'invalid-devices.json');
    writeFileSync(dataPath, JSON.stringify([
      { code: 'VALID-1', name: '会议室电脑', category: '电脑' },
      { code: 'INVALID-2', name: '', category: '电脑' }
    ]));
    const databasePath = join(folder, 'invalid-seed.sqlite');
    const result = spawnSync(process.execPath, ['--import', 'tsx', join(process.cwd(), 'scripts/seed.ts')], {
      cwd: process.cwd(),
      encoding: 'utf8',
      env: { ...process.env, DATABASE_PATH: databasePath, DEVICES_DATA_PATH: dataPath }
    });
    expect(result.status).not.toBe(0);
    const db = openDatabase(databasePath);
    databases.push(db);
    expect((db.prepare('SELECT count(*) AS count FROM devices').get() as { count: number }).count).toBe(0);
  });

  it('种子脚本重复执行不重复导入、不覆盖设备，并在缺失文件时仍创建账号', async () => {
    const { folder } = await setup();
    const databasePath = join(folder, 'seed-test.sqlite');
    const dataPath = join(folder, 'office-devices.json');
    writeFileSync(dataPath, JSON.stringify([
      { code: 'MEETING-001', name: '会议室显示器', category: '其他', location: '二楼会议室', note: '', disabled: false }
    ]));
    const scriptPath = join(process.cwd(), 'scripts/seed.ts');
    const env = { ...process.env, DATABASE_PATH: databasePath, DEVICES_DATA_PATH: dataPath };

    for (let run = 0; run < 2; run++) {
      const result = spawnSync(process.execPath, ['--import', 'tsx', scriptPath], {
        cwd: process.cwd(),
        encoding: 'utf8',
        env
      });
      expect(result.status).toBe(0);
    }

    const seededDb = openDatabase(databasePath);
    databases.push(seededDb);
    expect((seededDb.prepare('SELECT count(*) AS count FROM devices').get() as { count: number }).count).toBe(1);
    seededDb.prepare("UPDATE devices SET name='已人工维护的会议显示器' WHERE code='MEETING-001'").run();
    const rerun = spawnSync(process.execPath, ['--import', 'tsx', scriptPath], {
      cwd: process.cwd(),
      encoding: 'utf8',
      env
    });
    expect(rerun.status).toBe(0);
    expect(seededDb.prepare('SELECT name FROM devices WHERE code=?').get('MEETING-001'))
      .toEqual({ name: '已人工维护的会议显示器' });
    expect((seededDb.prepare('SELECT count(*) AS count FROM devices').get() as { count: number }).count).toBe(1);

    const missingDatabasePath = join(folder, 'accounts-without-devices.sqlite');
    const missing = spawnSync(process.execPath, ['--import', 'tsx', scriptPath], {
      cwd: process.cwd(),
      encoding: 'utf8',
      env: { ...env, DATABASE_PATH: missingDatabasePath, DEVICES_DATA_PATH: join(folder, 'missing.json') }
    });
    expect(missing.status).toBe(0);
    expect(missing.stderr).toContain('设备数据文件不存在');
    const accountsDb = openDatabase(missingDatabasePath);
    databases.push(accountsDb);
    expect((accountsDb.prepare('SELECT count(*) AS count FROM users').get() as { count: number }).count).toBe(2);
  });

  it('验证字段、字面搜索和脚本内容按普通文字处理', async () => {
    const { app, login } = await setup();
    const cookie = await login('admin', 'Admin123!');
    for (const payload of [
      { code: 'bad space', name: '会议设备', category: '其他' },
      { code: 'OFFICE-1', name: '', category: '其他' },
      { code: 'OFFICE-1', name: '会议设备', category: '未知分类' },
      { code: 'OFFICE-1', name: '会议设备', category: '其他', note: 'x'.repeat(501) }
    ]) {
      const response = await app.inject({ method: 'POST', url: '/api/admin/devices', headers: { cookie }, payload });
      expect(response.statusCode).toBe(400);
    }
    const created = await app.inject({
      method: 'POST',
      url: '/api/admin/devices',
      headers: { cookie },
      payload: { code: 'OFFICE-A', name: "100%_'会议音箱", category: '音频', note: '<script>内部备注</script>' }
    });
    expect(created.statusCode).toBe(201);
    expect((await app.inject({ url: '/api/devices?q=%25_%27', headers: { cookie } })).json().total).toBe(1);
    expect((await app.inject({ url: '/api/devices?q=office-a', headers: { cookie } })).json().total).toBe(1);
    expect((await app.inject({ url: '/api/devices?page=0', headers: { cookie } })).statusCode).toBe(400);
    const duplicateCode = await app.inject({
      method: 'POST',
      url: '/api/admin/devices',
      headers: { cookie },
      payload: { code: 'office-a', name: '重复会议音箱', category: '音频' }
    });
    expect(duplicateCode.statusCode).toBe(409);
    expect(duplicateCode.json().message).toBe('设备编号已存在');
    const updated = await app.inject({
      method: 'PUT',
      url: `/api/admin/devices/${created.json().device.id}`,
      headers: { cookie },
      payload: { code: 'CHANGED-CODE', name: '<script>会议设备</script>', category: '音频', note: '<script>内部备注</script>' }
    });
    expect(updated.json().device).toMatchObject({
      code: 'OFFICE-A',
      name: '<script>会议设备</script>',
      note: '<script>内部备注</script>'
    });
    await app.close();
  });

  it('在旧版数据库运行 db:init 和正式数据 seed 后保留账号并导入 14 条设备', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'phase2-migration-'));
    folders.push(folder);
    const databasePath = join(folder, 'old.sqlite');
    const oldDb = openDatabase(databasePath);
    databases.push(oldDb);
    oldDb.exec(`
      CREATE TABLE users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        role TEXT NOT NULL CHECK(role IN ('employee','admin')),
        password_salt TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE sessions (
        token_hash TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );
    `);
    const credentials = await hashPassword('LegacyOffice123!');
    oldDb.prepare('INSERT INTO users(username,name,role,password_salt,password_hash) VALUES(?,?,?,?,?)')
      .run('office-admin', '公司管理员', 'admin', credentials.salt, credentials.hash);
    oldDb.close();
    databases.splice(databases.indexOf(oldDb), 1);
    const devicesPath = join(folder, 'devices.json');
    writeFileSync(devicesPath, readFileSync(join(process.cwd(), 'scripts/seed-data/devices.json')));
    const env = { ...process.env, DATABASE_PATH: databasePath, DEVICES_DATA_PATH: devicesPath };
    for (const scriptName of ['init-db.ts', 'seed.ts']) {
      const result = spawnSync(
        process.execPath,
        ['--import', 'tsx', join(process.cwd(), 'scripts', scriptName)],
        { cwd: process.cwd(), encoding: 'utf8', env }
      );
      expect({ status: result.status, error: result.stderr }).toMatchObject({ status: 0 });
    }
    const db = openDatabase(databasePath);
    databases.push(db);
    const app = buildApp(db);
    const login = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'office-admin', password: 'LegacyOffice123!' }
    });
    expect(login.statusCode).toBe(200);
    const stats = db.prepare('SELECT count(*) AS total, sum(disabled) AS disabled FROM devices').get() as {
      total: number;
      disabled: number;
    };
    expect(stats).toEqual({ total: 14, disabled: 2 });
    expect((db.prepare('SELECT count(DISTINCT category) AS count FROM devices').get() as { count: number }).count).toBe(5);
    await app.close();
  });
});
