import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { DEVICE_CATEGORIES } from '../device-validation.js';
import { ApiError, request } from './api.js';
import { LoanRequestForm } from './LoanRequestForm.js';

const pageSize = 12;

type Device = {
  id: number;
  code: string;
  name: string;
  category: string;
  location: string;
  note: string;
  disabled: number;
  loanStatus: 'available' | 'pending' | 'borrowed' | 'disabled';
};

type DeviceFormValues = {
  code: string;
  name: string;
  category: string;
  location: string;
  note: string;
};

type DeviceResult = { devices: Device[]; total: number; page: number; pageSize: number };
type SearchCriteria = { q: string; category: string; status: string; page: number };
const emptyForm: DeviceFormValues = { code: '', name: '', category: '相机', location: '', note: '' };
const deviceStatusLabels: Record<Device['loanStatus'], string> = {
  available: '可借用',
  pending: '待审批',
  borrowed: '借出中',
  disabled: '已停用'
};

function readInitialCriteria(): SearchCriteria {
  if (location.pathname !== '/devices') return { q: '', category: '', status: '', page: 1 };
  const params = new URLSearchParams(location.search);
  const pageText = params.get('page');
  const page = pageText && /^[1-9]\d*$/.test(pageText) ? Number(pageText) : 1;
  return {
    q: params.get('q') || '',
    category: DEVICE_CATEGORIES.includes(params.get('category') as typeof DEVICE_CATEGORIES[number])
      ? params.get('category') || ''
      : '',
    status: ['available', 'pending', 'borrowed', 'disabled'].includes(params.get('status') || '') ? params.get('status') || '' : '',
    page: Number.isSafeInteger(page) ? page : 1
  };
}

function writeCriteria(criteria: SearchCriteria) {
  const params = new URLSearchParams();
  if (criteria.q) params.set('q', criteria.q);
  if (criteria.category) params.set('category', criteria.category);
  if (criteria.status) params.set('status', criteria.status);
  params.set('page', String(criteria.page));
  history.replaceState(null, '', `/devices?${params.toString()}`);
}

function confirmDisable(deviceName: string) {
  return window.confirm(`确定停用“${deviceName}”吗？`);
}

export function DeviceManager({ active, isAdmin, onUnauthorized }: {
  active: boolean;
  isAdmin: boolean;
  onUnauthorized: () => void;
}) {
  const initial = readInitialCriteria();
  const [q, setQuery] = useState(initial.q);
  const [category, setCategory] = useState(initial.category);
  const [status, setStatus] = useState(isAdmin || initial.status !== 'disabled' ? initial.status : '');
  const [page, setPage] = useState(initial.page);
  const [devices, setDevices] = useState<Device[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [form, setForm] = useState<DeviceFormValues | null>(null);
  const [editingDevice, setEditingDevice] = useState<Device | null>(null);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [loanDevice, setLoanDevice] = useState<Device | null>(null);
  const [loanEpoch, setLoanEpoch] = useState(0);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const requestId = useRef(0);
  const operationEpoch = useRef(0);
  const activeRef = useRef(active);
  activeRef.current = active;
  const criteriaRef = useRef<SearchCriteria>({ q, category, status, page });
  criteriaRef.current = { q, category, status, page };

  useLayoutEffect(() => {
    if (!active) {
      operationEpoch.current++;
      setSaving(false);
      setForm(null);
      setEditingDevice(null);
      setLoanDevice(null);
      setFormError('');
      setActionError('');
    }
    return () => {
      operationEpoch.current++;
    };
  }, [active]);

  function isCurrentOperation(epoch: number) {
    return activeRef.current && operationEpoch.current === epoch;
  }

  async function loadDevices(criteria = criteriaRef.current) {
    if (!activeRef.current) return;
    const id = ++requestId.current;
    setLoading(true);
    setError('');
    setDevices([]);
    writeCriteria(criteria);
    const params = new URLSearchParams({ page: String(criteria.page) });
    if (criteria.q) params.set('q', criteria.q);
    if (criteria.category) params.set('category', criteria.category);
    if (criteria.status) params.set('status', criteria.status);
    try {
      const result = await request<DeviceResult>(`/api/devices?${params.toString()}`);
      if (id !== requestId.current || !activeRef.current) return;
      const lastPage = Math.max(1, Math.ceil(result.total / pageSize));
      if (criteria.page > lastPage) {
        setTotal(result.total);
        setPage(lastPage);
        return;
      }
      setDevices(result.devices);
      setTotal(result.total);
    } catch (failure) {
      if (id !== requestId.current || !activeRef.current) return;
      const apiError = failure as ApiError;
      if (apiError.status === 401) onUnauthorized();
      else setError(apiError.message);
    } finally {
      if (id === requestId.current && activeRef.current) setLoading(false);
    }
  }

  useEffect(() => {
    if (!active) return;
    setActionError('');
    const criteria = criteriaRef.current;
    const queryTimer = window.setTimeout(() => void loadDevices(criteria), criteria.q ? 180 : 0);
    return () => {
      window.clearTimeout(queryTimer);
      requestId.current++;
    };
  }, [active, q, category, status, page]);

  useEffect(() => {
    if (!form) {
      if (dialogRef.current?.open) dialogRef.current.close();
      return;
    }
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, [form]);

  function openCreateForm() {
    setEditingDevice(null);
    setForm({ ...emptyForm });
    setFormError('');
    setActionError('');
  }

  function openEditForm(device: Device) {
    setEditingDevice(device);
    setForm({ code: device.code, name: device.name, category: device.category, location: device.location, note: device.note });
    setFormError('');
    setActionError('');
  }

  function dismissForm() {
    if (saving) return;
    setForm(null);
    setEditingDevice(null);
    setFormError('');
  }

  function openLoanForm(device: Device) {
    setLoanEpoch(operationEpoch.current);
    setLoanDevice(device);
  }

  async function saveDevice(event: React.FormEvent) {
    event.preventDefault();
    if (saving || !form || !activeRef.current) return;
    const epoch = operationEpoch.current;
    setSaving(true);
    setFormError('');
    try {
      const url = editingDevice ? `/api/admin/devices/${editingDevice.id}` : '/api/admin/devices';
      await request(url, { method: editingDevice ? 'PUT' : 'POST', body: JSON.stringify(form) });
      if (!isCurrentOperation(epoch)) return;
      setForm(null);
      setEditingDevice(null);
      await loadDevices(criteriaRef.current);
    } catch (failure) {
      if (!isCurrentOperation(epoch)) return;
      const apiError = failure as ApiError;
      if (apiError.status === 401) onUnauthorized();
      else setFormError(apiError.message);
    } finally {
      if (isCurrentOperation(epoch)) setSaving(false);
    }
  }

  async function changeStatus(device: Device, action: 'disable' | 'enable') {
    if (!activeRef.current) return;
    const epoch = operationEpoch.current;
    setActionError('');
    try {
      await request(`/api/admin/devices/${device.id}/${action}`, { method: 'POST' });
      if (!isCurrentOperation(epoch)) return;
      await loadDevices(criteriaRef.current);
    } catch (failure) {
      if (!isCurrentOperation(epoch)) return;
      const apiError = failure as ApiError;
      if (apiError.status === 401) onUnauthorized();
      else setActionError(apiError.message);
    }
  }

  const lastPage = Math.max(1, Math.ceil(total / pageSize));
  const needsPageCorrection = page > lastPage;

  return (
    <article className="device-card" hidden={!active}>
      <div className="device-title">
        <h1>设备列表</h1>
        {isAdmin && <button className="primary small" onClick={openCreateForm}>新增设备</button>}
      </div>
      <div className="filters">
        <label>搜索
          <input aria-label="搜索设备" placeholder="名称或编号" value={q} onChange={event => { setQuery(event.target.value); setPage(1); }} />
        </label>
        <label>分类
          <select aria-label="按分类筛选" value={category} onChange={event => { setCategory(event.target.value); setPage(1); }}>
            <option value="">全部分类</option>
            {DEVICE_CATEGORIES.map(item => <option key={item} value={item}>{item}</option>)}
          </select>
        </label>
        <label>状态
          <select aria-label="按状态筛选" value={status} onChange={event => { setStatus(event.target.value); setPage(1); }}>
            <option value="">全部状态</option>
            <option value="available">可借用</option>
            <option value="pending">待审批</option>
            <option value="borrowed">借出中</option>
            {isAdmin && <option value="disabled">已停用</option>}
          </select>
        </label>
      </div>
      {actionError && <div className="error-panel" role="alert">{actionError}</div>}
      {loading || needsPageCorrection ? <p role="status">正在加载设备…</p> : error ? (
        <div className="error-panel" role="alert"><span>{error}</span><button onClick={() => void loadDevices(criteriaRef.current)}>重试</button></div>
      ) : devices.length === 0 ? (
        <p className="empty-state">{q || category || status ? '没有符合条件的设备' : '设备列表为空'}</p>
      ) : (
        <div className="table-wrap device-table-wrap">
          <table className={isAdmin ? 'device-table admin' : 'device-table'}>
            <thead><tr><th>编号</th><th>名称</th><th>分类</th><th>存放位置</th><th>状态</th><th>{isAdmin ? '操作' : '借用'}</th></tr></thead>
            <tbody>{devices.map(device => <tr key={device.id}>
              <td>{device.code}</td>
              <td>{device.name}<small>{device.note}</small></td>
              <td>{device.category}</td>
              <td>{device.location || '—'}</td>
              <td>{deviceStatusLabels[device.loanStatus]}</td>
              {isAdmin && <td className="actions">
                <button onClick={() => openEditForm(device)}>编辑</button>
                {device.disabled
                  ? <button onClick={() => void changeStatus(device, 'enable')}>启用</button>
                  : <button onClick={() => { if (confirmDisable(device.name)) void changeStatus(device, 'disable'); }}>停用</button>}
              </td>}
              {!isAdmin && <td className="actions">
                {device.loanStatus === 'available' && (
                  <button className="primary small" onClick={() => openLoanForm(device)}>
                    申请借用
                  </button>
                )}
              </td>}
            </tr>)}</tbody>
          </table>
        </div>
      )}
      {!loading && !needsPageCorrection && !error && devices.length > 0 && (
        <div className="device-mobile-list">
          {devices.map(device => <section className="device-mobile-item" key={device.id}>
            <h2>{device.name}</h2>
            <dl>
              <div><dt>编号</dt><dd>{device.code}</dd></div>
              <div><dt>分类</dt><dd>{device.category}</dd></div>
              <div><dt>存放位置</dt><dd>{device.location || '—'}</dd></div>
              <div><dt>状态</dt><dd>{deviceStatusLabels[device.loanStatus]}</dd></div>
            </dl>
            {device.note && <p>{device.note}</p>}
            {!isAdmin && device.loanStatus === 'available' && (
              <div className="device-mobile-actions">
                <button className="primary small" onClick={() => openLoanForm(device)}>
                  申请借用
                </button>
              </div>
            )}
            {isAdmin && <div className="device-mobile-actions">
              <button onClick={() => openEditForm(device)}>编辑</button>
              {device.disabled
                ? <button onClick={() => void changeStatus(device, 'enable')}>启用</button>
                : <button onClick={() => { if (confirmDisable(device.name)) void changeStatus(device, 'disable'); }}>停用</button>}
            </div>}
          </section>)}
        </div>
      )}
      {!loading && !needsPageCorrection && !error && <div className="pagination">
        <span>共 {total} 条</span>
        <button disabled={page <= 1} onClick={() => setPage(current => Math.max(1, current - 1))}>上一页</button>
        <span>第 {page} / {lastPage} 页</span>
        <button disabled={page >= lastPage} onClick={() => setPage(current => current + 1)}>下一页</button>
      </div>}
      <dialog
        className="device-modal"
        ref={dialogRef}
        aria-labelledby="device-form-title"
        onKeyDown={event => {
          if (event.key !== 'Tab') return;
          const dialog = dialogRef.current;
          if (!dialog) return;
          const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(
            'input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled])'
          ));
          const first = focusable[0];
          const last = focusable[focusable.length - 1];
          if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
            event.preventDefault();
            last?.focus();
          } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
            event.preventDefault();
            first?.focus();
          }
        }}
        onCancel={event => { if (saving) event.preventDefault(); else dismissForm(); }}
      >
        {form && <form aria-label={editingDevice ? '编辑设备' : '新增设备'} onSubmit={saveDevice}>
          <h2 id="device-form-title">{editingDevice ? '编辑设备' : '新增设备'}</h2>
          {!editingDevice && <label>设备编号
            <input autoFocus required maxLength={32} value={form.code} onChange={event => setForm({ ...form, code: event.target.value })} />
          </label>}
          <label>设备名称
            <input
              autoFocus={Boolean(editingDevice)}
              required
              maxLength={60}
              value={form.name}
              onChange={event => setForm({ ...form, name: event.target.value })}
            />
          </label>
          <label>分类
            <select value={form.category} onChange={event => setForm({ ...form, category: event.target.value })}>
              {DEVICE_CATEGORIES.map(item => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <label>存放位置
            <input maxLength={60} value={form.location} onChange={event => setForm({ ...form, location: event.target.value })} />
          </label>
          <label>备注
            <textarea maxLength={500} value={form.note} onChange={event => setForm({ ...form, note: event.target.value })} />
          </label>
          {formError && <p className="error" role="alert">{formError}</p>}
          <div className="modal-actions">
            <button type="button" disabled={saving} onClick={dismissForm}>取消</button>
            <button type="submit" className="primary small" disabled={saving}>{saving ? '保存中…' : '保存'}</button>
          </div>
        </form>}
      </dialog>
      {loanDevice && <LoanRequestForm
        key={loanDevice.id}
        device={loanDevice}
        isCurrentOperation={() => isCurrentOperation(loanEpoch)}
        onClose={() => setLoanDevice(null)}
        onSubmitted={() => loadDevices(criteriaRef.current)}
        onUnauthorized={onUnauthorized}
      />}
    </article>
  );
}
