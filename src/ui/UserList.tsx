import { useEffect, useState } from 'react';
import { ApiError, request } from './api.js';

type User = { id: number; username: string; name: string; role: 'employee' | 'admin' };

export function UserList({ active, onUnauthorized }: { active: boolean; onUnauthorized: () => void }) {
  const [users, setUsers] = useState<User[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function loadUsers() {
    setLoading(true);
    setError('');
    try {
      const result = await request<{ users: User[] }>('/api/admin/users');
      setUsers(result.users);
    } catch (failure) {
      const apiError = failure as ApiError;
      if (apiError.status === 401) onUnauthorized();
      else setError(apiError.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (active) void loadUsers();
  }, [active]);

  return (
    <article className="users-card" hidden={!active}>
      <p className="eyebrow">管理</p>
      <h1>用户列表</h1>
      {loading && <p role="status">正在加载用户…</p>}
      {error && <div className="error-panel" role="alert"><span>{error}</span><button onClick={() => void loadUsers()}>重试</button></div>}
      {!loading && !error && (
        <div className="table-wrap">
          <table>
            <thead><tr><th>姓名</th><th>账号</th><th>角色</th></tr></thead>
            <tbody>{users.map(user => <tr key={user.id}>
              <td>{user.name}</td>
              <td>{user.username}</td>
              <td><span className="role-badge identity-badge">{user.role === 'admin' ? '管理员' : '员工'}</span></td>
            </tr>)}</tbody>
          </table>
        </div>
      )}
    </article>
  );
}
