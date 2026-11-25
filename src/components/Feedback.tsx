import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from 'lucide-react';
import { useAppStore } from '../state/appStore';
import { Button } from './Button';
import { Modal } from './Modal';

const TOAST_ICONS = { info: Info, success: CircleCheck, warning: TriangleAlert, error: CircleAlert } as const;

export function Toaster() {
  const toasts = useAppStore((s) => s.toasts);
  const dismiss = useAppStore((s) => s.dismissToast);
  return (
    <div className="toaster" role="region" aria-live="polite" aria-label="Notifications">
      {toasts.map((toast) => {
        const Icon = TOAST_ICONS[toast.tone];
        return (
          <div key={toast.id} className={`toast toast-${toast.tone}`} role={toast.tone === 'error' ? 'alert' : 'status'}>
            <Icon size={15} className="toast-icon" aria-hidden />
            <div className="toast-text">
              <div className="toast-title">{toast.title}</div>
              {toast.description && (
                <div className="toast-desc" title={toast.description}>
                  {toast.description}
                </div>
              )}
              {toast.reference && (
                <div className="toast-ref" title="Settings > Diagnostics & Logs: search for this reference">
                  Error reference: <span className="mono">{toast.reference}</span>
                </div>
              )}
            </div>
            <button type="button" className="toast-close" aria-label="Dismiss" onClick={() => dismiss(toast.id)}>
              <X size={14} />
            </button>
          </div>
        );
      })}
    </div>
  );
}

/** Global confirmation dialog driven by useAppStore().confirm(). */
export function ConfirmDialog() {
  const request = useAppStore((s) => s.confirmRequest);
  const resolve = useAppStore((s) => s.resolveConfirm);
  return (
    <Modal
      open={Boolean(request)}
      title={request?.title ?? ''}
      onClose={() => resolve(false)}
      width={440}
      initialFocus=".modal-footer .btn-primary, .modal-footer .btn-danger"
      footer={
        <>
          <Button variant="ghost" onClick={() => resolve(false)}>
            Cancel
          </Button>
          <Button variant={request?.tone === 'danger' ? 'danger' : 'primary'} onClick={() => resolve(true)}>
            {request?.confirmLabel ?? 'Confirm'}
          </Button>
        </>
      }
    >
      <p className="confirm-message">{request?.message}</p>
    </Modal>
  );
}
