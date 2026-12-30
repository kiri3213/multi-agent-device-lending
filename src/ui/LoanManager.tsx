import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ApiError, request } from './api.js';
import { LoanActions } from './LoanActions.js';
import { Modal } from './Modal.js';

const pageSize = 12;
const statusLabels: Record<string, string> = {
  pending: '待审批',
  borrowed: '借出中',
  rejected: '已拒绝',
  cancelled: '已撤回',
  returned: '已归还',
  overdue: '逾期'
};

type Loan = {
  id: number;
  deviceId: number;
  deviceCode: string;
  deviceName: string;
  employeeName?: string;
  purpose: string;
  dueDate: string;
  status: string;
  rejectionReason: string | null;
};

type Result = {
  loans: Loan[];
  total: number;
  page: number;
  pageSize: number;
  today: string;
};

type Action = 'cancel' | 'approve' | 'return' | 'reject';

function validStatus(value: string | null, isAdmin: boolean) {
  if (value === 'all') return isAdmin ? 'all' : '';
  if (!value) return isAdmin ? 'pending' : '';
  if (!Object.hasOwn(statusLabels, value)) return isAdmin ? 'pending' : '';
  if (value === 'overdue' && !isAdmin) return 'overdue';
  return value;
}

function criteriaFromUrl(isAdmin: boolean) {
  const params = new URLSearchParams(location.search);
  const rawPage = Number(params.get('page') || '1');
  return {
    status: validStatus(params.get('status'), isAdmin),
    q: params.get('q') || '',
    page: Number.isSafeInteger(rawPage) && rawPage > 0 ? rawPage : 1
  };
}

function statusLabel(loan: Loan, today: string) {
  if (loan.status === 'borrowed' && loan.dueDate < today) return '逾期';
  return statusLabels[loan.status] || '状态未知';
}

function criteriaUrl(isAdmin: boolean, status: string, q: string, page: number) {
  const params = new URLSearchParams();
  if (status) params.set('status', status);
  if (isAdmin && q) params.set('q', q);
  params.set('page', String(page));
  return `${isAdmin ? '/admin/loans' : '/my-loans'}?${params.toString()}`;
}

export function LoanManager({
  active,
  isAdmin,
  requestedStatus,
  resetCriteriaKey = 0,
  onUnauthorized
}: {
  active: boolean;
  isAdmin: boolean;
  requestedStatus?: string;
  resetCriteriaKey?: number;
  onUnauthorized: () => void;
}) {
  const initial = criteriaFromUrl(isAdmin);
  const [status, setStatus] = useState(initial.status);
  const [query, setQuery] = useState(initial.q);
  const [page, setPage] = useState(initial.page);
  const [result, setResult] = useState<Result | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState<number | null>(null);
  const [rejectId, setRejectId] = useState<number | null>(null);
  const [reason, setReason] = useState('');
  const [rejectError, setRejectError] = useState('');
  const requestId = useRef(0);
  const operationEpoch = useRef(0);
  const activeRef = useRef(active);
  const priorResetCriteriaKey = useRef(resetCriteriaKey);
  const criteriaRef = useRef({ status, query, page });
  activeRef.current = active;
  criteriaRef.current = { status, query, page };

  useLayoutEffect(() => {
    if (!active) {
      requestId.current++;
      operationEpoch.current++;
      setBusy(null);
      setRejectId(null);
      setReason('');
      setRejectError('');
      setActionError('');
    }
  }, [active]);

  useEffect(() => {
    if (!active) return;
    const shouldResetCriteria = priorResetCriteriaKey.current !== resetCriteriaKey;
    priorResetCriteriaKey.current = resetCriteriaKey;
    if (shouldResetCriteria) {
      setStatus(isAdmin ? 'pending' : '');
      setQuery('');
      setPage(1);
      return;
    }
    const fromUrl = criteriaFromUrl(isAdmin);
    const nextStatus = requestedStatus
      ? validStatus(requestedStatus, isAdmin)
      : fromUrl.status;
    setStatus(nextStatus);
    setQuery(fromUrl.q);
    setPage(fromUrl.page);
  }, [active, isAdmin, requestedStatus, resetCriteriaKey]);

  async function load(options: { preserveActionError?: boolean } = {}) {
    if (!activeRef.current) return;
    const criteria = criteriaRef.current;
    const id = ++requestId.current;
    setLoading(true);
    setLoadError('');
    if (!options.preserveActionError) setActionError('');
    history.replaceState(null, '', criteriaUrl(isAdmin, criteria.status, criteria.query, criteria.page));

    const endpoint = isAdmin ? '/api/admin/loans' : '/api/loans';
    const params = new URLSearchParams({ page: String(criteria.page) });
    if (criteria.status && criteria.status !== 'all') params.set('status', criteria.status);
    if (isAdmin && criteria.query) params.set('q', criteria.query);
    try {
      const data = await request<Result>(`${endpoint}?${params.toString()}`);
      if (id !== requestId.current || !activeRef.current) return;
      setResult(data);
      const lastPage = Math.max(1, Math.ceil(data.total / pageSize));
      if (criteria.page > lastPage) setPage(lastPage);
    } catch (failure) {
      if (id !== requestId.current || !activeRef.current) return;
      const apiError = failure as ApiError;
      if (apiError.status === 401) onUnauthorized();
      else setLoadError(apiError.message);
    } finally {
      if (id === requestId.current && activeRef.current) setLoading(false);
    }
  }

  useEffect(() => {
    if (!active) return;
    const timer = window.setTimeout(() => void load(), isAdmin && query ? 180 : 0);
    return () => {
      window.clearTimeout(timer);
      requestId.current++;
    };
  }, [active, isAdmin, status, query, page, resetCriteriaKey]);

  function openReject(loan: Loan) {
    setRejectId(loan.id);
    setReason('');
    setRejectError('');
  }

  async function performAction(loan: Loan, action: Action) {
    if (busy !== null) return;
    if (action === 'approve' && !window.confirm(`确认通过“${loan.deviceName}”的借用申请吗？`)) return;
    if (action === 'return' && !window.confirm(`确认已收到“${loan.deviceName}”吗？`)) return;

    const epoch = operationEpoch.current;
    setBusy(loan.id);
    setActionError('');
    setRejectError('');
    const endpoint = action === 'cancel'
      ? `/api/loans/${loan.id}/cancel`
      : `/api/admin/loans/${loan.id}/${action}`;
    try {
      await request(endpoint, {
        method: 'POST',
        ...(action === 'reject' ? { body: JSON.stringify({ reason }) } : {})
      });
      if (epoch !== operationEpoch.current || !activeRef.current) return;
      setRejectId(null);
      setReason('');
      await load({ preserveActionError: true });
    } catch (failure) {
      if (epoch !== operationEpoch.current || !activeRef.current) return;
      const apiError = failure as ApiError;
      if (apiError.status === 401) {
        onUnauthorized();
        return;
      }
      if (action === 'reject' && apiError.status === 409) {
        setRejectId(null);
        setReason('');
        setRejectError('');
        setActionError('该申请已处理');
      } else if (action === 'reject') setRejectError(apiError.message);
      else setActionError(apiError.message);
      await load({ preserveActionError: true });
    } finally {
      if (epoch === operationEpoch.current) setBusy(null);
    }
  }

  const lastPage = result ? Math.max(1, Math.ceil(result.total / pageSize)) : 1;
  const correctingPage = result !== null && page > lastPage;

  function actionsFor(loan: Loan) {
    return (
      <LoanActions
        status={loan.status}
        isAdmin={isAdmin}
        disabled={busy !== null}
        onAction={action => void performAction(loan, action)}
        onReject={() => openReject(loan)}
      />
    );
  }

  return (
    <article className={`device-card loan-card ${isAdmin ? 'admin-loans' : 'employee-loans'}`} hidden={!active}>
      <div className="device-title">
        <h1>{isAdmin ? '借用管理' : '我的借用'}</h1>
      </div>
      <div className="filters">
        {isAdmin && (
            <label className="loan-search-filter">搜索
            <input
              aria-label="搜索借用"
              value={query}
              onChange={event => { setQuery(event.target.value); setPage(1); }}
              placeholder="设备名称、编号或员工姓名"
            />
          </label>
        )}
        <label className="loan-status-filter">状态
          <select
            aria-label="借用状态"
            value={status}
            onChange={event => { setStatus(event.target.value); setPage(1); }}
          >
            <option value={isAdmin ? 'all' : ''}>全部状态</option>
            {Object.entries(statusLabels).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
      </div>

      {actionError && <div className="error-panel" role="alert">{actionError}</div>}
      {loading && <p role="status">正在加载借用记录…</p>}
      {!loading && loadError && (
        <div className="error-panel" role="alert">
          <span>{loadError}</span>
          <button onClick={() => void load()}>重试</button>
        </div>
      )}
      {!loading && !loadError && result && result.loans.length === 0 && (
        <p className="empty-state">没有符合条件的借用记录</p>
      )}
      {!loading && !loadError && correctingPage && <p role="status">正在返回最后一页…</p>}
      {!loading && !loadError && !correctingPage && result && result.loans.length > 0 && (
        <>
          <div className="table-wrap loan-table-wrap">
            <table className="loan-table">
              <colgroup>
                <col className="loan-device-col" />
                {isAdmin && <col className="loan-employee-col" />}
                <col className="loan-purpose-col" />
                <col className="loan-date-col" />
                <col className="loan-status-col" />
                <col className="loan-action-col" />
              </colgroup>
              <thead>
                <tr>
                  <th>设备</th>
                  {isAdmin && <th>员工</th>}
                  <th>用途</th>
                  <th>预计归还</th>
                  <th>状态</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {result.loans.map(loan => (
                  <tr key={loan.id}>
                    <td>{loan.deviceName}<small>{loan.deviceCode}</small></td>
                    {isAdmin && <td>{loan.employeeName}</td>}
                    <td className="loan-long">
                      {loan.purpose}
                      {loan.rejectionReason && <small>拒绝原因：{loan.rejectionReason}</small>}
                    </td>
                    <td className="loan-date-cell">{loan.dueDate}</td>
                    <td className="loan-status-cell">
                      <strong className={statusLabel(loan, result.today) === '逾期' ? 'overdue' : ''}>
                        {statusLabel(loan, result.today)}
                      </strong>
                    </td>
                    <td className="loan-actions">{actionsFor(loan)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="loan-mobile-list">
            {result.loans.map(loan => (
              <section className="loan-mobile-item" key={loan.id}>
                <h2>{loan.deviceName}</h2>
                <p>{loan.deviceCode}{isAdmin && loan.employeeName ? ` · ${loan.employeeName}` : ''}</p>
                <p className="loan-long">用途：{loan.purpose}</p>
                <p>预计归还：<span className="loan-date-cell">{loan.dueDate}</span></p>
                <p>状态：<strong className={statusLabel(loan, result.today) === '逾期' ? 'overdue' : ''}>
                  {statusLabel(loan, result.today)}
                </strong></p>
                {loan.rejectionReason && <p className="loan-long">拒绝原因：{loan.rejectionReason}</p>}
                <div className="loan-actions">{actionsFor(loan)}</div>
              </section>
            ))}
          </div>
        </>
      )}
      {!loading && !loadError && result && !correctingPage && (
        <div className="pagination">
          <span>共 {result.total} 条</span>
          <button disabled={page <= 1} onClick={() => setPage(current => Math.max(1, current - 1))}>上一页</button>
          <span>第 {page} / {lastPage} 页</span>
          <button disabled={page >= lastPage} onClick={() => setPage(current => current + 1)}>下一页</button>
        </div>
      )}

      <Modal
        open={rejectId !== null}
        title="拒绝借用申请"
        onClose={() => { setRejectId(null); setRejectError(''); }}
      >
        <form onSubmit={event => {
          event.preventDefault();
          const loan = result?.loans.find(item => item.id === rejectId);
          if (loan) void performAction(loan, 'reject');
        }}>
          <label>拒绝原因
            <textarea
              autoFocus
              required
              maxLength={200}
              value={reason}
              onChange={event => setReason(event.target.value)}
            />
          </label>
          {rejectError && <p className="error" role="alert">{rejectError}</p>}
          <div className="modal-actions">
            <button type="button" onClick={() => setRejectId(null)}>取消</button>
            <button className="primary small" disabled={!reason.trim() || busy !== null}>
              {busy === rejectId ? '提交中…' : '确认拒绝'}
            </button>
          </div>
        </form>
      </Modal>
    </article>
  );
}
