import React from 'react';
import { Sparkles, Menu } from 'lucide-react';

export default function Header({ currentTab, health, onToggleSidebar }) {
  const mlCheck = health?.checks?.find((c) => c.name === 'ml_engine');
  const isMlOnline = mlCheck?.status === 'Healthy';

  return (
    <header className="top-header">
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
        <button
          className="btn-secondary mobile-menu-btn"
          style={{ padding: '8px' }}
          onClick={onToggleSidebar}
          aria-label="Toggle Navigation"
        >
          <Menu size={18} />
        </button>
        <div>
          <h1 style={{ fontSize: '1.65rem', fontWeight: 800, letterSpacing: '-0.02em', color: '#FFFFFF' }}>
            {currentTab === 'overview' && 'Fintech Vision Portfolio'}
            {currentTab === 'dataset' && 'Asset Management & Dataset Repository'}
            {currentTab === 'training' && 'SAM 3 Model Fine-Tuning Terminal'}
            {currentTab === 'inference' && 'Live SAM 3 Inference & Segmentation'}
          </h1>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.88rem', marginTop: '4px' }}>
            Segment Anything Model (SAM 3) adapted for Financial Document & Asset Classification
          </p>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
        <div style={{
          background: 'rgba(15, 23, 42, 0.6)',
          border: '1px solid var(--border)',
          borderRadius: '12px',
          padding: '8px 14px',
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
        }}>
          <span
            className="status-dot"
            style={{
              backgroundColor: isMlOnline ? 'var(--emerald-accent)' : 'var(--amber-accent)',
              boxShadow: isMlOnline ? '0 0 8px var(--emerald-accent)' : '0 0 8px var(--amber-accent)',
            }}
          />
          <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>ML Engine:</span>
          <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#FFFFFF', fontFamily: 'var(--font-mono)' }}>
            {isMlOnline ? 'FASTAPI ONLINE' : 'CLI / STANDBY'}
          </span>
        </div>

        <div style={{
          background: 'rgba(16, 185, 129, 0.1)',
          border: '1px solid rgba(16, 185, 129, 0.3)',
          borderRadius: '12px',
          padding: '8px 14px',
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
        }}>
          <Sparkles size={15} color="var(--emerald-accent)" />
          <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--emerald-accent)' }}>
            SAM 3 Adapter Active
          </span>
        </div>
      </div>
    </header>
  );
}
