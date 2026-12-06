import { useState } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';

export default function EmailAuthForm({ onSuccess, submitLabels = { login: 'Sign In with Email', register: 'Create Operator Account' }, compact = false }) {
  const { loginEmail, registerEmail } = useAuth();
  const [mode, setMode] = useState('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (mode === 'register' && name.trim().length < 3) {
      setError('Name must be at least 3 characters');
      return;
    }
    if (!email.trim()) {
      setError('Email is required');
      return;
    }
    if (password.length < (mode === 'register' ? 8 : 1)) {
      setError(mode === 'register' ? 'Password must be at least 8 characters' : 'Password is required');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'register') {
        await registerEmail(name.trim(), email.trim(), password);
      } else {
        await loginEmail(email.trim(), password);
      }
      onSuccess?.(mode);
    } catch (err) {
      setError(err.response?.data?.errors?.[0]?.msg || err.response?.data?.error || 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  };

  const inputPadding = compact ? '10px 14px' : '11px 14px';

  return (
    <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: compact ? '10px' : '12px' }}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', padding: '4px', borderRadius: '10px', background: 'var(--nav-hover-bg)', marginBottom: compact ? '0' : '4px' }}>
        {['login', 'register'].map(tab => (
          <button
            key={tab}
            type="button"
            onClick={() => { setMode(tab); setError(''); }}
            style={{
              padding: compact ? '7px' : '8px',
              borderRadius: '8px',
              border: 'none',
              cursor: 'pointer',
              fontSize: '12px',
              fontWeight: 700,
              background: mode === tab ? 'var(--nav-active-bg)' : 'transparent',
              color: mode === tab ? 'var(--accent-blue)' : 'var(--text-secondary)',
            }}
          >
            {tab === 'login' ? 'Sign In' : 'Register'}
          </button>
        ))}
      </div>

      {error && (
        <div style={{ padding: '10px 12px', background: 'var(--risk-extreme-tint)', borderLeft: '3px solid var(--accent-red)', color: 'var(--text-primary)', fontSize: '12px', borderRadius: '6px', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <AlertTriangle size={14} style={{ color: 'var(--accent-red)', flexShrink: 0 }} /> {error}
        </div>
      )}

      {mode === 'register' && (
        <input
          type="text"
          placeholder="Full Name (min 3 chars)"
          value={name}
          onChange={e => setName(e.target.value)}
          className="glass-input"
          style={{ width: '100%', padding: inputPadding, fontSize: '13px' }}
        />
      )}
      <input
        type="email"
        placeholder="Email address"
        value={email}
        onChange={e => setEmail(e.target.value)}
        className="glass-input"
        style={{ width: '100%', padding: inputPadding, fontSize: '13px' }}
      />
      <input
        type="password"
        placeholder={mode === 'register' ? 'Password (min 8 chars)' : 'Password'}
        value={password}
        onChange={e => setPassword(e.target.value)}
        className="glass-input"
        style={{ width: '100%', padding: inputPadding, fontSize: '13px' }}
      />
      <button type="submit" disabled={submitting} className="primary-btn" style={{ width: '100%', padding: '12px', fontSize: '13px', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}>
        {submitting && <Loader2 size={15} className="spinning" />}
        {mode === 'login' ? submitLabels.login : submitLabels.register}
      </button>
    </form>
  );
}
