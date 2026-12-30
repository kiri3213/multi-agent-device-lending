import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

export const defaultDatabasePath = resolve(process.cwd(), 'data', 'app.sqlite');

export function openDatabase(path = process.env.DATABASE_PATH || defaultDatabasePath): DatabaseSync {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  return db;
}

export function initializeSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('employee', 'admin')),
      password_salt TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sessions_expiry_idx ON sessions(expires_at);
    CREATE TABLE IF NOT EXISTS devices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE COLLATE NOCASE,
      name TEXT NOT NULL,
      category TEXT NOT NULL CHECK (category IN ('相机','投影仪','电脑','音频','其他')),
      location TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
      disabled INTEGER NOT NULL DEFAULT 0 CHECK (disabled IN (0,1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS devices_category_status_idx ON devices(category, disabled);
    CREATE TABLE IF NOT EXISTS loans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      device_id INTEGER NOT NULL REFERENCES devices(id),
      employee_id INTEGER NOT NULL REFERENCES users(id),
      purpose TEXT NOT NULL,
      due_date TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('pending','borrowed','rejected','cancelled','returned')),
      rejection_reason TEXT,
      handler_id INTEGER REFERENCES users(id),
      requested_at TEXT NOT NULL,
      handled_at TEXT,
      returned_at TEXT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS loans_active_device_idx ON loans(device_id) WHERE status IN ('pending','borrowed');
    CREATE INDEX IF NOT EXISTS loans_employee_idx ON loans(employee_id, requested_at DESC);
    CREATE INDEX IF NOT EXISTS loans_status_idx ON loans(status, requested_at DESC);
  `);
}
