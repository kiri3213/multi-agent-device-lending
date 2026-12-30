type LoanAction = 'cancel' | 'approve' | 'return' | 'reject';

export function LoanActions({
  status,
  isAdmin,
  disabled,
  onAction,
  onReject
}: {
  status: string;
  isAdmin: boolean;
  disabled: boolean;
  onAction: (action: LoanAction) => void;
  onReject: () => void;
}) {
  if (!isAdmin && status === 'pending') {
    return <button disabled={disabled} onClick={() => onAction('cancel')}>撤回</button>;
  }
  if (isAdmin && status === 'pending') {
    return <>
      <button className="primary small" disabled={disabled} onClick={() => onAction('approve')}>通过</button>
      <button disabled={disabled} onClick={onReject}>拒绝</button>
    </>;
  }
  if (isAdmin && status === 'borrowed') {
    return <button disabled={disabled} onClick={() => onAction('return')}>确认归还</button>;
  }
  return null;
}
