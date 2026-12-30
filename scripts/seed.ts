import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { validateDeviceInput } from '../src/device-validation.js';
import { hashPassword } from '../src/auth.js';
import { initializeSchema, openDatabase } from '../src/db.js';

type SeedDevice = {
  code: string;
  name: string;
  category: string;
  location?: string;
  note?: string;
  disabled?: boolean;
};

const database = openDatabase();
initializeSchema(database);

const accounts = [
  { username: 'employee', name: '林小雨', role: 'employee' as const, password: 'Employee123!' },
  { username: 'admin', name: '周管理员', role: 'admin' as const, password: 'Admin123!' }
];

for (const account of accounts) {
  const existing = database.prepare('SELECT id FROM users WHERE username = ?').get(account.username);
  if (existing) continue;

  const credentials = await hashPassword(account.password);
  database.prepare('INSERT INTO users (username, name, role, password_salt, password_hash) VALUES (?, ?, ?, ?, ?)')
    .run(account.username, account.name, account.role, credentials.salt, credentials.hash);
}

const dataPath = resolve(process.env.DEVICES_DATA_PATH || 'scripts/seed-data/devices.json');
if (!existsSync(dataPath)) {
  console.error(`设备数据文件不存在：${dataPath}；已继续完成账号初始化。`);
} else {
  const records = parseRecords(readFileSync(dataPath, 'utf8'), dataPath);
  seedDevices(records);
}

seedLoans();

database.close();
console.log('假账号和设备初始化完成。');

function parseRecords(contents: string, path: string): SeedDevice[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(contents);
  } catch {
    throw new Error(`设备数据文件不是有效 JSON：${path}`);
  }
  if (!Array.isArray(parsed)) throw new Error('设备数据文件必须是数组');
  return parsed as SeedDevice[];
}

function seedDevices(records: SeedDevice[]) {
  const insert = database.prepare(`
    INSERT INTO devices (code, name, category, location, note, disabled)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (code) DO NOTHING
  `);

  database.exec('BEGIN IMMEDIATE');
  try {
    for (const [index, record] of records.entries()) {
      if (!record || typeof record !== 'object' || Array.isArray(record)) {
        throw new Error(`第 ${index + 1} 条设备数据格式错误`);
      }
      const validated = validateDeviceInput(record, true);
      if (!validated.value || (record.disabled !== undefined && typeof record.disabled !== 'boolean')) {
        throw new Error(`第 ${index + 1} 条设备数据字段无效：${validated.message || '是否停用必须是布尔值'}`);
      }
      const device = validated.value;
      insert.run(device.code, device.name, device.category, device.location, device.note, record.disabled === true ? 1 : 0);
    }
    database.exec('COMMIT');
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}

function seedLoans() {
  database.exec('BEGIN IMMEDIATE');
  try {
    const total = (database.prepare('SELECT count(*) AS count FROM loans').get() as { count: number }).count;
    if (total !== 0) {
      database.exec('ROLLBACK');
      return;
    }
    const employee = database.prepare("SELECT id FROM users WHERE role='employee' ORDER BY id LIMIT 1")
      .get() as { id: number } | undefined;
    const admin = database.prepare("SELECT id FROM users WHERE role='admin' ORDER BY id LIMIT 1")
      .get() as { id: number } | undefined;
    if (!employee || !admin) {
      database.exec('ROLLBACK');
      return;
    }
    const devices = database.prepare('SELECT id FROM devices WHERE disabled=0 ORDER BY id LIMIT 4')
      .all() as Array<{ id: number }>;
    if (devices.length < 4) {
      database.exec('ROLLBACK');
      return;
    }
    const now = new Date();
    const localDate = (dayOffset: number) => {
      const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset, 12);
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    };
    const pastTimestamp = (dayOffset: number, hour: number) => {
      const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset, hour);
      return date.toISOString();
    };
    const insert = database.prepare(`
      INSERT INTO loans(
        device_id, employee_id, purpose, due_date, status, rejection_reason,
        handler_id, requested_at, handled_at, returned_at
      ) VALUES(?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)
    `);
    const pendingRequestedAt = pastTimestamp(-1, 9);
    const borrowedRequestedAt = pastTimestamp(-2, 9);
    const borrowedHandledAt = pastTimestamp(-1, 9);
    const overdueRequestedAt = pastTimestamp(-5, 9);
    const overdueHandledAt = pastTimestamp(-4, 9);
    const returnedRequestedAt = pastTimestamp(-7, 9);
    const returnedHandledAt = pastTimestamp(-6, 9);
    const returnedAt = pastTimestamp(-1, 16);
    insert.run(devices[0].id, employee.id, '市场部季度活动拍摄', localDate(7), 'pending', null, pendingRequestedAt, null, null);
    insert.run(devices[1].id, employee.id, '新员工入职培训演示', localDate(5), 'borrowed', admin.id, borrowedRequestedAt, borrowedHandledAt, null);
    insert.run(devices[2].id, employee.id, '办公区设备盘点支持', localDate(-2), 'borrowed', admin.id, overdueRequestedAt, overdueHandledAt, null);
    insert.run(
      devices[3].id, employee.id, '部门会议音频测试', localDate(-2), 'returned', admin.id,
      returnedRequestedAt, returnedHandledAt, returnedAt
    );
    database.exec('COMMIT');
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}
