import { useEffect, useState } from 'react';
import { ApiError, request } from './api.js';

type Summary = { pending: number; borrowed: number; overdue: number };
type Result = { total: number };

export function LoanDashboard({
  active,
  isAdmin,
  onUnauthorized,
  onNavigate
}: {
  active: boolean;
  isAdmin: boolean;
  onUnauthorized: () => void;
  onNavigate: (page: 'myloans' | 'adminloans', status: string) => void;
}) {
  const [counts, setCounts] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    if (!active) return () => { current = false; };
    setLoading(true);
    setError('');
    setCounts(null);
    const endpoint = isAdmin ? '/api/admin/loans' : '/api/loans';
    const statuses = isAdmin ? ['pending', 'borrowed', 'overdue'] : ['borrowed', 'overdue'];

    void Promise.all(statuses.map(status =>
      request<Result>(`${endpoint}?status=${status}&page=1`)
    )).then(results => {
      if (!current) return;
      const values = Object.fromEntries(statuses.map((status, index) => [status, results[index].total]));
      setCounts({ pending: values.pending || 0, borrowed: values.borrowed || 0, overdue: values.overdue || 0 });
      setError('');
    }).catch(failure => {
      if (!current) return;
      const apiError = failure as ApiError;
      if (apiError.status === 401) onUnauthorized();
      else setError(apiError.message);
    }).finally(() => {
      if (current) setLoading(false);
    });

    return () => { current = false; };
  }, [active, attempt, isAdmin, onUnauthorized]);

  if (!active) return null;
  const target = isAdmin ? 'adminloans' : 'myloans';

  return (
    <section className="loan-dashboard" aria-label="借用概况" aria-live="polite">
      {loading && <p role="status">正在加载借用概况…</p>}
      {!loading && error && (
        <div className="error-panel" role="alert">
          <span>{error}</span>
          <button onClick={() => setAttempt(value => value + 1)}>重试</button>
        </div>
      )}
      {!loading && !error && counts && (
        <>
          <button onClick={() => onNavigate(target, isAdmin ? 'pending' : 'borrowed')}>
            <strong>{isAdmin ? counts.pending : counts.borrowed}</strong>
            <span>{isAdmin ? '待审批' : '借出中'}</span>
          </button>
          {isAdmin && (
            <button onClick={() => onNavigate('adminloans', 'borrowed')}>
              <strong>{counts.borrowed}</strong>
              <span>借出中</span>
            </button>
          )}
          <button
            className={counts.overdue > 0 ? 'has-overdue' : undefined}
            onClick={() => onNavigate(target, 'overdue')}
          >
            <strong>{counts.overdue}</strong>
            <span>逾期</span>
          </button>
        </>
      )}
    </section>
  );
}
