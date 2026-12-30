import { useEffect, useRef, useState } from 'react';
import { ApiError, request } from './api.js';
import { ConnectionFailure, LoginPage } from './LoginPage.js';
import { DeviceManager } from './DeviceManager.js';
import { UserList } from './UserList.js';
import { LoanManager } from './LoanManager.js';
import { LoanDashboard } from './LoanDashboard.js';

type User = { id: number; username: string; name: string; role: 'employee' | 'admin' };
type Page = 'home' | 'devices' | 'users' | 'myloans' | 'adminloans';

function initialPage(): Page {
  if (location.pathname === '/admin/users') return 'users';
  if (location.pathname === '/devices') return 'devices';
  if (location.pathname === '/my-loans') return 'myloans';
  if (location.pathname === '/admin/loans') return 'adminloans';
  return 'home';
}

function initialAdminLoanStatus() {
  const status = new URLSearchParams(location.search).get('status') || '';
  return ['all', 'pending', 'borrowed', 'rejected', 'cancelled', 'returned', 'overdue'].includes(status)
    ? status
    : 'pending';
}

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionError, setSessionError] = useState('');
  const [loginError, setLoginError] = useState('');
  const [pageError, setPageError] = useState('');
  const [page, setPage] = useState<Page>(initialPage);
  const [adminLoanStatus, setAdminLoanStatus] = useState(initialAdminLoanStatus);
  const [loanResetKey, setLoanResetKey] = useState(0);
  const sessionEpoch = useRef(0);

  function clearAccountState() {
    sessionEpoch.current++;
    setUser(null);
    setLoading(false);
    setPage('home');
    setPageError('');
    setSessionError('');
    history.replaceState(null, '', '/login');
  }

  async function loadSession() {
    const epoch = ++sessionEpoch.current;
    setLoading(true);
    setSessionError('');
    try {
      const result = await request<{ user: User }>('/api/auth/me');
      if (epoch !== sessionEpoch.current) return;
      setUser(result.user);
    } catch (failure) {
      const apiError = failure as ApiError;
      if (epoch !== sessionEpoch.current) return;
      if (apiError.status === 401) clearAccountState();
      else setSessionError(apiError.message);
    } finally {
      if (epoch === sessionEpoch.current) setLoading(false);
    }
  }

  useEffect(() => {
    void loadSession();
  }, []);

  useEffect(() => {
    if (!user) return;
    const forbiddenPage = (page === 'users' || page === 'adminloans') && user.role !== 'admin'
      || page === 'myloans' && user.role !== 'employee';
    if (!forbiddenPage) return;
    setPage('home');
    history.replaceState(null, '', '/');
  }, [user, page]);

  useEffect(() => {
    if (page !== 'users') setPageError('');
  }, [page]);

  async function login(username: string, password: string) {
    const epoch = ++sessionEpoch.current;
    setLoginError('');
    const result = await request<{ user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password })
    });
    if (epoch !== sessionEpoch.current) return;
    setUser(result.user);
    setPageError('');
    setSessionError('');
    setPage('home');
    history.replaceState(null, '', '/');
  }

  async function logout() {
    const epoch = ++sessionEpoch.current;
    setPageError('');
    try {
      await request('/api/auth/logout', { method: 'POST' });
      if (epoch !== sessionEpoch.current) return;
    } catch (failure) {
      if (epoch !== sessionEpoch.current) return;
      if ((failure as ApiError).status !== 401) {
        setPageError('退出失败，请重试');
        return;
      }
    }
    if (epoch === sessionEpoch.current) clearAccountState();
  }

  function handleUnauthorized() {
    clearAccountState();
  }

  if (loading) return <main className="loading">正在加载…</main>;
  if (!user && sessionError) return <ConnectionFailure message={sessionError} onRetry={() => void loadSession()} />;
  if (!user) return <LoginPage error={loginError} onLogin={login} />;

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="wordmark" href="/" onClick={event => {
          event.preventDefault();
          setPageError('');
          setPage('home');
          history.replaceState(null, '', '/');
        }}>设备借还管理</a>
        <div className="account">
          <span className="avatar">{user.name.slice(0, 1)}</span>
          <div className="account-copy">
            <strong>{user.name}</strong>
            <span>{user.role === 'admin' ? '管理员' : '员工'}</span>
          </div>
          <button className="logout" onClick={() => void logout()}>退出</button>
        </div>
      </header>
      <section className="content">
        {pageError && <div className="error-panel" role="alert">
          <span>{pageError}</span>
          <button onClick={() => void logout()}>重试</button>
        </div>}
        <nav className="navigation">
          <button className={page === 'home' ? 'nav-active' : ''} aria-current={page === 'home' ? 'page' : undefined} onClick={() => {
            setPageError('');
            setPage('home');
            history.replaceState(null, '', '/');
          }}>工作台</button>
          <button className={page === 'devices' ? 'nav-active' : ''} aria-current={page === 'devices' ? 'page' : undefined} onClick={() => {
            setPageError('');
            setPage('devices');
          }}>设备列表</button>
          {user.role === 'admin' && (
            <button
              className={page === 'users' ? 'nav-active' : ''}
              aria-current={page === 'users' ? 'page' : undefined}
              onClick={() => {
                setPageError('');
                setPage('users');
                history.replaceState(null, '', '/admin/users');
              }}
            >用户列表</button>
          )}
          {user.role === 'employee' && (
            <button
              className={page === 'myloans' ? 'nav-active' : ''}
              aria-current={page === 'myloans' ? 'page' : undefined}
              onClick={() => {
                setPageError('');
                setLoanResetKey(value => value + 1);
                setPage('myloans');
                history.replaceState(null, '', '/my-loans');
              }}
            >我的借用</button>
          )}
          {user.role === 'admin' && (
            <button
              className={page === 'adminloans' ? 'nav-active' : ''}
              aria-current={page === 'adminloans' ? 'page' : undefined}
              onClick={() => {
                setPageError('');
                setLoanResetKey(value => value + 1);
                setAdminLoanStatus('pending');
                setPage('adminloans');
                history.replaceState(null, '', '/admin/loans?status=pending&page=1');
              }}
            >借用管理</button>
          )}
        </nav>
        <article className="welcome-card" hidden={page !== 'home'}>
          <span className="welcome-icon">✦</span>
          <p className="eyebrow">工作台</p>
          <h1>你好，{user.name}</h1>
          <p className="subheading">你已通过身份验证，可以开始使用设备借还管理。</p>
          <div className="identity">
            <span>当前身份</span>
            <strong className="identity-badge">{user.role === 'admin' ? '管理员' : '员工'}</strong>
          </div>
          <LoanDashboard
            active={page === 'home'}
            isAdmin={user.role === 'admin'}
            onUnauthorized={handleUnauthorized}
            onNavigate={(next, status) => {
              if (next === 'adminloans') setAdminLoanStatus(status);
              setPage(next);
              history.replaceState(null, '', `${next === 'adminloans' ? '/admin/loans' : '/my-loans'}?status=${status}&page=1`);
            }}
          />
        </article>
        {user.role === 'admin' && <UserList active={page === 'users'} onUnauthorized={handleUnauthorized} />}
        <DeviceManager
          active={page === 'devices'}
          isAdmin={user.role === 'admin'}
          onUnauthorized={handleUnauthorized}
        />
        {user.role === 'employee' && (
          <LoanManager
            active={page === 'myloans'}
            isAdmin={false}
            resetCriteriaKey={loanResetKey}
            onUnauthorized={handleUnauthorized}
          />
        )}
        {user.role === 'admin' && (
          <LoanManager
            active={page === 'adminloans'}
            isAdmin
            requestedStatus={adminLoanStatus}
            resetCriteriaKey={loanResetKey}
            onUnauthorized={handleUnauthorized}
          />
        )}
      </section>
    </main>
  );
}
