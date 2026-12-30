import { useRef, useState } from 'react';

type LoginPageProps = {
  error: string;
  onLogin: (username: string, password: string) => Promise<void>;
};

export function LoginPage({ error, onLogin }: LoginPageProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [localError, setLocalError] = useState('');
  const usernameInput = useRef<HTMLInputElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setLocalError('');
    const missingUsername = !username.trim();
    const missingPassword = password.length === 0;
    if (missingUsername || missingPassword) {
      setLocalError(missingUsername && missingPassword ? '请输入账号和密码' : missingUsername ? '请输入账号' : '请输入密码');
      (missingUsername ? usernameInput : passwordInput).current?.focus();
      return;
    }
    try {
      await onLogin(username, password);
      setPassword('');
    } catch (failure) {
      setLocalError((failure as Error).message);
    }
  }

  return (
    <main className="login-shell">
      <section className="login-card">
        <div className="brand-mark" aria-hidden="true">借</div>
        <p className="eyebrow">设备借还管理</p>
        <h1>欢迎回来</h1>
        <p className="subheading">登录以继续使用工作台</p>
        <form onSubmit={submit}>
          <label htmlFor="username">账号</label>
          <input
            ref={usernameInput}
            id="username"
            name="username"
            autoComplete="username"
            value={username}
            onChange={event => setUsername(event.target.value)}
          />
          <label htmlFor="password">密码</label>
          <input
            ref={passwordInput}
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={event => setPassword(event.target.value)}
          />
          {(localError || error) && <p className="error" role="alert">{localError || error}</p>}
          <button className="primary" type="submit">登录</button>
        </form>
        <p className="hint">请使用管理员分配的账号登录</p>
      </section>
    </main>
  );
}

export function ConnectionFailure({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <main className="login-shell">
      <section className="login-card">
        <p className="eyebrow">设备借还管理</p>
        <h1>暂时无法连接</h1>
        <p className="error" role="alert">{message}</p>
        <button className="primary" onClick={onRetry}>重试</button>
      </section>
    </main>
  );
}
