import { useState, type FormEvent } from 'react';
import { AlertCircle, Loader2, Lock, LogIn, ShieldAlert } from 'lucide-react';
import { apiRequest } from '../../api/client';
import Logo from '../Logo';

interface AdminLoginProps {
  onSuccess: () => void;
}

export default function AdminLogin({ onSuccess }: AdminLoginProps) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    if (!password) {
      setError('Please enter the admin password.');
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest<{ ok: boolean }>('/admin/login', {
        method: 'POST',
        body: JSON.stringify({ password }),
      });
      onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="admin-shell admin-login-screen">
      <form className="admin-login-card" onSubmit={handleSubmit}>
        <span className="admin-login-logo">
          <Logo size={36} />
        </span>
        <h1>WebWaale Admin</h1>
        <p className="admin-login-sub">Sign in to manage customer enquiries.</p>

        {error && (
          <div className="form-banner error" role="alert">
            <AlertCircle size={17} aria-hidden="true" />
            {error}
          </div>
        )}

        <div className="form-field">
          <label htmlFor="admin-password">Password</label>
          <div className="admin-password-wrap">
            <Lock size={17} aria-hidden="true" />
            <input
              id="admin-password"
              className="field-input"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter admin password"
              maxLength={256}
            />
          </div>
        </div>

        <button type="submit" className="btn btn-primary btn-block" disabled={submitting}>
          {submitting ? (
            <>
              <Loader2 className="spin" size={18} aria-hidden="true" />
              Signing in…
            </>
          ) : (
            <>
              Sign in
              <LogIn size={17} aria-hidden="true" />
            </>
          )}
        </button>

        <p className="admin-dev-note">
          <ShieldAlert size={14} aria-hidden="true" />
          Development MVP — single shared password from the ADMIN_PASSWORD environment variable.
          Strengthen authentication before any public deployment.
        </p>
      </form>
    </div>
  );
}
