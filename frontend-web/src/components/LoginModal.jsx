import React, { useState } from 'react';
import { ShieldCheck, Lock, Sparkles } from 'lucide-react';
import { api } from '../services/api';

export default function LoginModal({ onAuthenticated }) {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('FintechSam3!');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleLogin = async (e) => {
    e.preventDefault();
    setError('');
    setIsSubmitting(true);
    try {
      const res = await api.login(username.trim(), password);
      onAuthenticated({ username: res.username, role: res.role });
    } catch (err) {
      setError(err.message || 'Authentication failed.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div style={{
      minHeight: '100vh',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '24px',
    }}>
      <div className="fintech-card" style={{ width: '420px', maxWidth: '100%', padding: '32px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '20px' }}>
          <div className="brand-icon-box">
            <Sparkles size={22} color="#FFFFFF" />
          </div>
          <div>
            <div className="brand-title" style={{ fontSize: '1.3rem' }}>SAM 3 Fintech Lab</div>
            <div className="brand-tag">JWT PROTECTED ACCESS</div>
          </div>
        </div>

        <p style={{ color: 'var(--text-muted)', fontSize: '0.86rem', marginBottom: '20px' }}>
          Sign in to manage financial vision datasets, launch PyTorch SAM 3 fine-tuning runs, and inspect live inference masks.
        </p>

        {error && (
          <div style={{
            background: 'rgba(244, 63, 94, 0.12)',
            border: '1px solid rgba(244, 63, 94, 0.4)',
            color: '#FDA4AF',
            borderRadius: '10px',
            padding: '10px 12px',
            fontSize: '0.82rem',
            marginBottom: '16px',
          }}>
            {error}
          </div>
        )}

        <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div>
            <label style={{ fontSize: '0.78rem', color: 'var(--text-muted)', display: 'block', marginBottom: '5px' }}>
              Username
            </label>
            <input
              type="text"
              className="fintech-input"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
            />
          </div>

          <div>
            <label style={{ fontSize: '0.78rem', color: 'var(--text-muted)', display: 'block', marginBottom: '5px' }}>
              Password
            </label>
            <input
              type="password"
              className="fintech-input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>

          <button
            type="submit"
            className="btn-primary"
            style={{ width: '100%', justifyContent: 'center', marginTop: '6px', padding: '12px' }}
            disabled={isSubmitting}
          >
            <Lock size={16} /> {isSubmitting ? 'Verifying Credentials...' : 'Sign In with JWT'}
          </button>
        </form>

        <div style={{
          marginTop: '18px',
          paddingTop: '14px',
          borderTop: '1px solid var(--border)',
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          fontSize: '0.76rem',
          color: 'var(--text-faint)',
        }}>
          <ShieldCheck size={15} color="var(--emerald-accent)" />
          <span>Demo Admin pre-filled (`admin` / `FintechSam3!`) for local testing.</span>
        </div>
      </div>
    </div>
  );
}
