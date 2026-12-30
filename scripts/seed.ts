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
