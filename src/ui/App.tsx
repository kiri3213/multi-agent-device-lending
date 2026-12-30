import { useEffect, useRef, useState } from 'react';

type User = { id: number; username: string; name: string; role: 'employee' | 'admin' };
const roleNames = { employee: '员工', admin: '管理员' };

class ApiError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, credentials: 'same-origin', headers: { ...(init?.body === undefined ? {} : { 'content-type': 'application/json' }), ...init?.headers } });
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new ApiError(result.message || '请求失败', response.status);
  }
  return response.json() as Promise<T>;
}

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState<'home' | 'users'>(location.pathname === '/admin/users' ? 'users' : 'home');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [sessionError, setSessionError] = useState('');
  const [loginError, setLoginError] = useState('');
  const [pageError, setPageError] = useState('');
  const [users, setUsers] = useState<User[]>([]);
  const usernameInput = useRef<HTMLInputElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);

  async function loadCurrentUser() {
    setLoading(true);
    setSessionError('');
    try {
      const { user: current } = await request<{ user: User }>('/api/auth/me');
      setUser(current);
    } catch (e) {
      const failure = e as ApiError;
      setUser(null);
      if (failure.status === 401) {
        history.replaceState(null, '', '/login');
      } else {
        setSessionError(failure.message);
      }
    } finally {
      setLoading(false);
    }
  }

  async function loadUsers() {
    setPageError('');
    try {
      const { users: list } = await request<{ users: User[] }>('/api/admin/users');
      setUsers(list);
    } catch (e) {
      const failure = e as ApiError;
      if (failure.status === 401) {
        setUsers([]); setPageError(''); setUser(null); history.replaceState(null, '', '/login');
      } else {
        setPageError(failure.message);
      }
    }
  }

  useEffect(() => {
    void loadCurrentUser();
  }, []);

  useEffect(() => {
    if (loading || !user) return;
    if (user.role !== 'admin' && page === 'users') {
      setPage('home');
      history.replaceState(null, '', '/');
      return;
    } else if (user.role === 'admin' && page === 'users') void loadUsers();
  }, [user, page, loading]);

  async function login(event: React.FormEvent) {
    event.preventDefault(); setLoginError('');
    const usernameMissing = !username.trim();
    const passwordMissing = password.length === 0;
    if (usernameMissing || passwordMissing) {
      setLoginError(usernameMissing && passwordMissing ? '请输入账号和密码' : usernameMissing ? '请输入账号' : '请输入密码');
      (usernameMissing ? usernameInput : passwordInput).current?.focus();
      return;
    }
    try {
      const result = await request<{ user: User }>('/api/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) });
      setUser(result.user); setPassword(''); setPageError(''); setPage('home'); history.replaceState(null, '', '/');
    } catch (e) { setLoginError((e as Error).message); }
  }

  function navigate(nextPage: 'home' | 'users', path: string) {
    setPageError('');
    setPage(nextPage);
    history.replaceState(null, '', path);
  }

  async function logout() {
    setPageError('');
    try {
      await request('/api/auth/logout', { method: 'POST' });
      setUsers([]); setPageError(''); setUser(null); setPage('home'); history.replaceState(null, '', '/login');
    } catch (e) {
      const failure = e as ApiError;
      if (failure.status === 401) {
        setUsers([]); setPageError(''); setUser(null); setPage('home'); history.replaceState(null, '', '/login');
      } else {
        setPageError(failure.message);
      }
    }
  }

  if (loading) return <main className="loading">正在加载…</main>;
  if (!user && sessionError) return <main className="login-shell"><section className="login-card"><p className="eyebrow">设备借还管理</p><h1>暂时无法连接</h1><p className="error" role="alert">{sessionError}</p><button className="primary" onClick={() => void loadCurrentUser()}>重试</button></section></main>;
  if (!user) return <main className="login-shell"><section className="login-card">
    <div className="brand-mark" aria-hidden="true">借</div><p className="eyebrow">设备借还管理</p><h1>欢迎回来</h1><p className="subheading">登录以继续使用工作台</p>
    <form onSubmit={login}>
      <label htmlFor="username">账号</label><input ref={usernameInput} id="username" name="username" autoComplete="username" value={username} onChange={e => setUsername(e.target.value)} />
      <label htmlFor="password">密码</label><input ref={passwordInput} id="password" name="password" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} />
      {loginError && <p className="error" role="alert">{loginError}</p>}
      <button className="primary" type="submit">登录</button>
    </form>
    <p className="hint">请使用管理员分配的账号登录</p>
  </section></main>;

  return <main className="app-shell"><header className="topbar"><a className="wordmark" href="/" onClick={e => { e.preventDefault(); navigate('home', '/'); }}>设备借还管理</a>
    <div className="account"><span className="avatar">{user.name.slice(0, 1)}</span><div className="account-copy"><strong>{user.name}</strong><span>{roleNames[user.role]}</span></div><button className="logout" onClick={logout}>退出</button></div>
  </header><section className="content">
    {pageError && <div className="error-panel" role="alert"><span>{pageError}</span><button onClick={() => void (page === 'users' ? loadUsers() : loadCurrentUser())}>重试</button></div>}
    {user.role === 'admin' && <nav className="navigation"><button className={page === 'home' ? 'nav-active' : ''} aria-current={page === 'home' ? 'page' : undefined} onClick={() => navigate('home', '/')}>工作台</button><button className={page === 'users' ? 'nav-active' : ''} aria-current={page === 'users' ? 'page' : undefined} onClick={() => navigate('users', '/admin/users')}>用户列表</button></nav>}
    {page === 'home' ? <article className="welcome-card"><span className="welcome-icon">✦</span><p className="eyebrow">工作台</p><h1>你好，{user.name}</h1><p className="subheading">你已通过身份验证，可以开始使用设备借还管理。</p><div className="identity"><span>当前身份</span><strong className="identity-badge">{roleNames[user.role]}</strong></div></article> : <article className="users-card"><p className="eyebrow">管理</p><h1>用户列表</h1><div className="table-wrap"><table><thead><tr><th>姓名</th><th>账号</th><th>角色</th></tr></thead><tbody>{users.map(item => <tr key={item.id}><td>{item.name}</td><td>{item.username}</td><td><span className="role-badge identity-badge">{roleNames[item.role]}</span></td></tr>)}</tbody></table></div></article>}
  </section></main>;
}
