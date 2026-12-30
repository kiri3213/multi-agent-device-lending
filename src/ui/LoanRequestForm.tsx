import { useState } from 'react';
import { ApiError, request } from './api.js';
import { Modal } from './Modal.js';

type Device = { id: number; name: string };

function localDateOffset(offset: number) {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() + offset);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function LoanRequestForm({
  device,
  isCurrentOperation,
  onClose,
  onSubmitted,
  onUnauthorized
}: {
  device: Device;
  isCurrentOperation: () => boolean;
  onClose: () => void;
  onSubmitted: () => Promise<void>;
  onUnauthorized: () => void;
}) {
  const [purpose, setPurpose] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      await request('/api/loans', {
        method: 'POST',
        body: JSON.stringify({ deviceId: device.id, purpose, dueDate })
      });
      if (!isCurrentOperation()) return;
      onClose();
      await onSubmitted();
    } catch (failure) {
      if (!isCurrentOperation()) return;
      const apiError = failure as ApiError;
      if (apiError.status === 401) onUnauthorized();
      else setError(apiError.message);
    } finally {
      if (isCurrentOperation()) setSaving(false);
    }
  }

  return (
    <Modal open title={`申请借用：${device.name}`} onClose={() => { if (!saving) onClose(); }}>
      <form onSubmit={event => void submit(event)}>
        <label>借用用途
          <textarea
            autoFocus
            required
            maxLength={200}
            value={purpose}
            onChange={event => setPurpose(event.target.value)}
          />
        </label>
        <label>预计归还日期
          <input
            type="date"
            required
            min={localDateOffset(0)}
            max={localDateOffset(30)}
            aria-describedby="loan-due-date-hint"
            value={dueDate}
            onChange={event => setDueDate(event.target.value)}
          />
          <span className="field-hint" id="loan-due-date-hint">
            可选今天起 30 天内的日期
          </span>
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="modal-actions">
          <button type="button" disabled={saving} onClick={onClose}>取消</button>
          <button type="submit" className="primary small" disabled={saving}>
            {saving ? '提交中…' : '提交申请'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
