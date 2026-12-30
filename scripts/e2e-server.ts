import { openDatabase, initializeSchema } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { startServer } from '../src/server.js';
import { createServer } from 'vite';

const db = openDatabase(':memory:');
initializeSchema(db);
for (const item of [
  { username: 'test_employee', name: '界面员工甲', role: 'employee', password: 'E2eEmployee123!' },
  { username: 'test_admin', name: '界面管理员甲', role: 'admin', password: 'E2eAdmin123!' }
]) {
  const credentials = await hashPassword(item.password);
  db.prepare('INSERT INTO users (username, name, role, password_salt, password_hash) VALUES (?, ?, ?, ?, ?)')
    .run(item.username, item.name, item.role, credentials.salt, credentials.hash);
}
const app = await startServer(db, 0);
const address = app.server.address();
if (!address || typeof address === 'string') throw new Error('无法读取临时 API 端口');
process.env.API_PROXY_TARGET = `http://127.0.0.1:${address.port}`;
const web = await createServer({ configFile: 'vite.config.ts', server: { host: '127.0.0.1', port: 4173, strictPort: true } });
await web.listen();
let shuttingDown = false;
const shutdown = async () => {
  if (shuttingDown) return;
  shuttingDown = true;
  try {
    await Promise.all([app.close(), web.close()]);
  } finally {
    db.close();
  }
};
process.once('SIGINT', () => void shutdown());
process.once('SIGTERM', () => void shutdown());
