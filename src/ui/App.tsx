import { useEffect, useState } from 'react';
import { ApiError, request } from './api.js';
import { ConnectionFailure, LoginPage } from './LoginPage.js';
import { DeviceManager } from './DeviceManager.js';
import { UserList } from './UserList.js';

type User = { id: number; username: string; name: string; role: 'employee' | 'admin' };
type Page = 'home' | 'devices' | 'users';

function initialPage(): Page {
  if (location.pathname === '/admin/users') return 'users';
  if (location.pathname === '/devices') return 'devices';
  return 'home';
}

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionError, setSessionError] = useState('');
  const [loginError, setLoginError] = useState('');
  const [pageError, setPageError] = useState('');
  const [page, setPage] = useState<Page>(initialPage);

  function clearAccountState() {
    setUser(null);
    setPage('home');
    setPageError('');
    setSessionError('');
    history.replaceState(null, '', '/login');
  }

  async function loadSession() {
    setLoading(true);
    setSessionError('');
    try {
      const result = await request<{ user: User }>('/api/auth/me');
      setUser(result.user);
    } catch (failure) {
      const apiError = failure as ApiError;
      if (apiError.status === 401) clearAccountState();
      else setSessionError(apiError.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadSession();
  }, []);

  useEffect(() => {
    if (!user || page !== 'users' || user.role === 'admin') return;
    setPage('home');
    history.replaceState(null, '', '/');
  }, [user, page]);

  useEffect(() => {
    if (page !== 'users') setPageError('');
  }, [page]);

  async function login(username: string, password: string) {
    setLoginError('');
    const result = await request<{ user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password })
    });
    setUser(result.user);
    setPageError('');
    setSessionError('');
    setPage('home');
    history.replaceState(null, '', '/');
  }

  async function logout() {
    setPageError('');
    try {
      await request('/api/auth/logout', { method: 'POST' });
    } catch (failure) {
      if ((failure as ApiError).status !== 401) {
        setPageError('退出失败，请重试');
        return;
      }
    }
    clearAccountState();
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
        </article>
        {user.role === 'admin' && <UserList active={page === 'users'} onUnauthorized={handleUnauthorized} />}
        <DeviceManager
          active={page === 'devices'}
          isAdmin={user.role === 'admin'}
          onUnauthorized={handleUnauthorized}
        />
      </section>
    </main>
  );
}
