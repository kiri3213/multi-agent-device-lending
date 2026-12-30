import { openDatabase, initializeSchema } from '../src/db.js';
import { hashPassword } from '../src/auth.js';

const db = openDatabase();
initializeSchema(db);
const accounts = [
  { username: 'employee', name: '林小雨', role: 'employee' as const, password: 'Employee123!' },
  { username: 'admin', name: '周管理员', role: 'admin' as const, password: 'Admin123!' }
];
for (const account of accounts) {
  if (db.prepare('SELECT id FROM users WHERE username = ?').get(account.username)) continue;
  const credentials = await hashPassword(account.password);
  db.prepare('INSERT INTO users (username, name, role, password_salt, password_hash) VALUES (?, ?, ?, ?, ?)')
    .run(account.username, account.name, account.role, credentials.salt, credentials.hash);
}
db.close();
console.log('假账号初始化完成。');
