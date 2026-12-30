import type { FastifyInstance } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';

type LoanStatus = 'pending' | 'borrowed' | 'rejected' | 'cancelled' | 'returned';
type LoanInput = { purpose: string; dueDate: string };

function formatDate(date: Date) {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function dateExists(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const parsed = new Date(year, month - 1, day);
  return parsed.getFullYear() === year && parsed.getMonth() === month - 1 && parsed.getDate() === day;
}

function validateLoanInput(body: unknown, today: string): { value?: LoanInput; message?: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { message: '请填写借用用途和预计归还日期' };
  }
  const input = body as Record<string, unknown>;
  if (typeof input.purpose !== 'string' || !input.purpose.trim() || input.purpose.trim().length > 200) {
    return { message: '借用用途为必填项，长度为 1 至 200 字' };
  }
  if (!dateExists(input.dueDate)) return { message: '预计归还日期格式或日期无效' };
  const [year, month, day] = today.split('-').map(Number);
  const maxDate = new Date(year, month - 1, day + 30);
  const latest = formatDate(maxDate);
  if (input.dueDate < today || input.dueDate > latest) {
    return { message: '预计归还日期须为今天至 30 天内' };
  }
  return { value: { purpose: input.purpose.trim(), dueDate: input.dueDate } };
}

function pageNumber(query: Record<string, unknown>): number | null {
  const value = query.page === undefined ? '1' : String(query.page);
  if (!/^[1-9]\d*$/.test(value)) return null;
  const page = Number(value);
  return Number.isSafeInteger(page) ? page : null;
}

const selectLoans = `
  SELECT l.id, l.device_id AS deviceId, d.code AS deviceCode, d.name AS deviceName,
    l.employee_id AS employeeId, u.name AS employeeName, l.purpose,
    l.due_date AS dueDate, l.status, l.rejection_reason AS rejectionReason,
    l.handler_id AS handlerId, l.requested_at AS requestedAt,
    l.handled_at AS handledAt, l.returned_at AS returnedAt
  FROM loans l
  JOIN devices d ON d.id = l.device_id
  JOIN users u ON u.id = l.employee_id`;

function isUniqueLoanFailure(error: unknown) {
  const failure = error as { code?: string; message?: string };
  return failure.code?.includes('CONSTRAINT') === true
    || failure.message?.includes('UNIQUE constraint failed: loans.device_id') === true;
}

export function registerLoanRoutes(app: FastifyInstance, db: DatabaseSync, clock: () => Date) {
  const today = () => formatDate(clock());

  app.post('/api/loans', async (request, reply) => {
    if (request.currentUser?.role !== 'employee') {
      return reply.code(403).send({ message: '只有员工可以申请借用' });
    }
    const input = validateLoanInput(request.body, today());
    if (!input.value) return reply.code(400).send({ message: input.message });
    const body = request.body as Record<string, unknown>;
    if (typeof body.deviceId !== 'number' || !Number.isSafeInteger(body.deviceId) || body.deviceId < 1) {
      return reply.code(400).send({ message: '设备编号无效' });
    }

    try {
      db.exec('BEGIN IMMEDIATE');
      const device = db.prepare('SELECT id FROM devices WHERE id=? AND disabled=0').get(body.deviceId);
      if (!device) {
        db.exec('ROLLBACK');
        return reply.code(404).send({ message: '设备不存在或已停用' });
      }
      const created = db.prepare(`
        INSERT INTO loans(device_id, employee_id, purpose, due_date, status, requested_at)
        VALUES(?, ?, ?, ?, 'pending', ?)
      `).run(body.deviceId, request.currentUser.id, input.value.purpose, input.value.dueDate, clock().toISOString());
      db.exec('COMMIT');
      const loan = db.prepare(`${selectLoans} WHERE l.id=?`).get(created.lastInsertRowid);
      return reply.code(201).send({ loan });
    } catch (error) {
      db.exec('ROLLBACK');
      if (isUniqueLoanFailure(error)) return reply.code(409).send({ message: '该设备已被申请或借出' });
      throw error;
    }
  });

  app.get('/api/loans', async (request, reply) => {
    if (request.currentUser?.role !== 'employee') {
      return reply.code(403).send({ message: '只有员工可以查看个人借用' });
    }
    const query = request.query as Record<string, unknown>;
    const page = pageNumber(query);
    if (page === null) return reply.code(400).send({ message: '页码必须是正整数' });
    if (query.status !== undefined && typeof query.status !== 'string') {
      return reply.code(400).send({ message: '查询参数格式不正确' });
    }
    const statuses = ['pending', 'borrowed', 'rejected', 'cancelled', 'returned', 'overdue'];
    if (query.status && !statuses.includes(String(query.status))) {
      return reply.code(400).send({ message: '借用状态不正确' });
    }
    const overdue = query.status === 'overdue';
    const statusClause = overdue
      ? " AND l.status='borrowed' AND l.due_date < ?"
      : query.status ? ' AND l.status=?' : '';
    const values = overdue
      ? [request.currentUser.id, today()]
      : query.status ? [request.currentUser.id, query.status] : [request.currentUser.id];
    const total = (db.prepare(`
      SELECT count(*) AS count FROM loans l WHERE l.employee_id=?${statusClause}
    `).get(...values) as { count: number }).count;
    const loans = db.prepare(`
      ${selectLoans} WHERE l.employee_id=?${statusClause}
      ORDER BY l.requested_at DESC, l.id DESC LIMIT 12 OFFSET ?
    `).all(...values, (page - 1) * 12);
    return { loans, total, page, pageSize: 12, today: today() };
  });

  app.post('/api/loans/:id/cancel', async (request, reply) => {
    if (request.currentUser?.role !== 'employee') {
      return reply.code(403).send({ message: '只有员工可以撤回申请' });
    }
    const id = Number((request.params as { id: string }).id);
    const changed = db.prepare(`
      UPDATE loans SET status='cancelled', handled_at=?, handler_id=?
      WHERE id=? AND employee_id=? AND status='pending'
    `).run(clock().toISOString(), request.currentUser.id, id, request.currentUser.id);
    if (changed.changes) return { ok: true };
    const ownRecord = db.prepare('SELECT id FROM loans WHERE id=? AND employee_id=?')
      .get(id, request.currentUser.id);
    if (!ownRecord) return reply.code(404).send({ message: '借用记录不存在' });
    return reply.code(409).send({ message: '该申请已处理，无法撤回' });
  });

  app.get('/api/admin/loans', async (request, reply) => {
    if (request.currentUser?.role !== 'admin') {
      return reply.code(403).send({ message: '没有权限访问此内容' });
    }
    const query = request.query as Record<string, unknown>;
    const page = pageNumber(query);
    if (page === null) return reply.code(400).send({ message: '页码必须是正整数' });
    if (['q', 'status'].some(key => query[key] !== undefined && typeof query[key] !== 'string')) {
      return reply.code(400).send({ message: '查询参数格式不正确' });
    }
    const statuses = ['pending', 'borrowed', 'rejected', 'cancelled', 'returned', 'overdue'];
    if (query.status && !statuses.includes(String(query.status))) {
      return reply.code(400).send({ message: '借用状态不正确' });
    }
    const clauses: string[] = [];
    const values: (string | number)[] = [];
    if (query.status === 'overdue') {
      clauses.push("l.status='borrowed' AND l.due_date < ?");
      values.push(today());
    } else if (query.status) {
      clauses.push('l.status=?');
      values.push(String(query.status));
    }
    if (query.q) {
      clauses.push('(instr(lower(d.name),lower(?))>0 OR instr(lower(d.code),lower(?))>0 OR instr(lower(u.name),lower(?))>0)');
      values.push(String(query.q), String(query.q), String(query.q));
    }
    const where = clauses.length ? ` WHERE ${clauses.join(' AND ')}` : '';
    const total = (db.prepare(`
      SELECT count(*) AS count FROM loans l
      JOIN devices d ON d.id=l.device_id JOIN users u ON u.id=l.employee_id${where}
    `).get(...values) as { count: number }).count;
    const loans = db.prepare(`
      ${selectLoans}${where}
      ORDER BY CASE WHEN l.status='pending' THEN 0 ELSE 1 END, l.requested_at DESC
      LIMIT 12 OFFSET ?
    `).all(...values, (page - 1) * 12);
    return { loans, total, page, pageSize: 12, today: today() };
  });

  app.post('/api/admin/loans/:id/:action', async (request, reply) => {
    if (request.currentUser?.role !== 'admin') {
      return reply.code(403).send({ message: '没有权限访问此内容' });
    }
    const id = Number((request.params as { id: string }).id);
    const action = (request.params as { action: string }).action;
    if (!['approve', 'reject', 'return'].includes(action)) {
      return reply.code(404).send({ message: '接口不存在' });
    }
    const row = db.prepare('SELECT status, due_date AS dueDate FROM loans WHERE id=?')
      .get(id) as { status: LoanStatus; dueDate: string } | undefined;
    if (!row) return reply.code(404).send({ message: '借用记录不存在' });

    if (action === 'reject') {
      const body = request.body as Record<string, unknown> | null;
      const reason = body && typeof body.reason === 'string' ? body.reason.trim() : '';
      if (!reason || reason.length > 200) {
        return reply.code(400).send({ message: '拒绝原因必填，长度为 1 至 200 字' });
      }
      const changed = db.prepare(`
        UPDATE loans SET status='rejected', rejection_reason=?, handler_id=?, handled_at=?
        WHERE id=? AND status='pending'
      `).run(reason, request.currentUser.id, clock().toISOString(), id);
      if (!changed.changes) return reply.code(409).send({ message: '该申请已处理' });
      return { ok: true };
    }

    if (action === 'approve') {
      if (row.dueDate < today()) {
        return reply.code(409).send({ message: '预计归还日期已过，不能通过该申请' });
      }
      const changed = db.prepare(`
        UPDATE loans SET status='borrowed', handler_id=?, handled_at=?
        WHERE id=? AND status='pending'
      `).run(request.currentUser.id, clock().toISOString(), id);
      if (!changed.changes) return reply.code(409).send({ message: '该申请已处理' });
      return { ok: true };
    }

    const changed = db.prepare(`
      UPDATE loans SET status='returned', handler_id=?, returned_at=?
      WHERE id=? AND status='borrowed'
    `).run(request.currentUser.id, clock().toISOString(), id);
    if (!changed.changes) return reply.code(409).send({ message: '只有借出中的设备可以确认归还' });
    return { ok: true };
  });
}
