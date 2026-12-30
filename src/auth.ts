import { randomBytes, scrypt as scryptCallback, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import type { DatabaseSync } from 'node:sqlite';

const scrypt = promisify(scryptCallback);
export const SESSION_TTL_SECONDS = 60 * 60 * 8;
export const COOKIE_NAME = 'device_session';

export type Role = 'employee' | 'admin';
export type PublicUser = { id: number; username: string; name: string; role: Role };
type UserRow = PublicUser & { password_salt: string; password_hash: string };

export async function hashPassword(password: string, salt = randomBytes(16).toString('hex')): Promise<{ salt: string; hash: string }> {
  const key = await scrypt(password, salt, 64) as Buffer;
  return { salt, hash: key.toString('hex') };
}

export async function verifyPassword(password: string, salt: string, expectedHex: string): Promise<boolean> {
  const actual = await scrypt(password, salt, 64) as Buffer;
  const expected = Buffer.from(expectedHex, 'hex');
  return expected.length === actual.length && timingSafeEqual(actual, expected);
}

export function publicUser(user: Pick<UserRow, 'id' | 'username' | 'name' | 'role'>): PublicUser {
  return { id: user.id, username: user.username, name: user.name, role: user.role };
}

export function findUser(db: DatabaseSync, username: string): UserRow | undefined {
  return db.prepare('SELECT id, username, name, role, password_salt, password_hash FROM users WHERE username = ?').get(username) as UserRow | undefined;
}

export function tokenDigest(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function createSession(db: DatabaseSync, userId: number, now = Date.now()): { token: string; expiresAt: number } {
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
  const token = randomBytes(32).toString('base64url');
  const expiresAt = now + SESSION_TTL_SECONDS * 1000;
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
    .run(tokenDigest(token), userId, expiresAt, now);
  return { token, expiresAt };
}

export function findSessionUser(db: DatabaseSync, token: string | undefined, now = Date.now()): PublicUser | undefined {
  if (!token || token.length > 128) return undefined;
  const row = db.prepare(`SELECT u.id, u.username, u.name, u.role FROM sessions s
    JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?`).get(tokenDigest(token), now) as PublicUser | undefined;
  return row;
}
