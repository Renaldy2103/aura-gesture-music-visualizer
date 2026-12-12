import { AlertTriangle, X } from 'lucide-react';
import type { AppError } from '../types/aura';

interface ErrorBannerProps {
  error: AppError;
  onDismiss?: () => void;
  actionLabel?: string;
  onAction?: () => void;
}

export function ErrorBanner({
  error,
  onDismiss,
  actionLabel,
  onAction,
}: ErrorBannerProps) {
  return (
    <div className="error-card" role="alert">
      <div className="error-card-header">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <AlertTriangle size={14} />
          {error.title}
        </span>
        {onDismiss ? (
          <button
            type="button"
            className="icon-btn icon-btn-square"
            style={{ width: 24, height: 24, border: 'none' }}
            onClick={onDismiss}
            aria-label="Dismiss error"
          >
            <X size={13} />
          </button>
        ) : null}
      </div>
      <div className="error-card-msg">{error.message}</div>
      <div className="error-card-recovery">{error.recovery}</div>
      {actionLabel && onAction ? (
        <div style={{ marginTop: 4 }}>
          <button
            type="button"
            className="icon-btn is-danger"
            style={{ height: 28, fontSize: '0.73rem' }}
            onClick={onAction}
          >
            {actionLabel}
          </button>
        </div>
      ) : null}
    </div>
  );
}
