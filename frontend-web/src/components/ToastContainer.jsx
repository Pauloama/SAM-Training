import React from 'react';
import { CheckCircle2, AlertTriangle, Info, X } from 'lucide-react';

export default function ToastContainer({ toasts, onDismiss }) {
  if (!toasts || toasts.length === 0) return null;

  return (
    <div style={{
      position: 'fixed',
      bottom: '24px',
      right: '24px',
      display: 'flex',
      flexDirection: 'column',
      gap: '10px',
      zIndex: 1000,
      maxWidth: '380px',
    }}>
      {toasts.map((t) => {
        const accent =
          t.type === 'error' ? 'var(--rose-accent)' :
          t.type === 'success' ? 'var(--emerald-accent)' :
          'var(--cyan-accent)';
        return (
          <div
            key={t.id}
            style={{
              background: 'rgba(15, 23, 42, 0.96)',
              border: `1px solid ${accent}`,
              borderRadius: '12px',
              padding: '12px 14px',
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              boxShadow: '0 10px 30px rgba(0,0,0,0.45)',
              color: '#F8FAFC',
              fontSize: '0.85rem',
            }}
          >
            {t.type === 'error' && <AlertTriangle size={18} color={accent} />}
            {t.type === 'success' && <CheckCircle2 size={18} color={accent} />}
            {t.type === 'info' && <Info size={18} color={accent} />}
            <span style={{ flex: 1 }}>{t.message}</span>
            <button
              onClick={() => onDismiss(t.id)}
              style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
            >
              <X size={14} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
