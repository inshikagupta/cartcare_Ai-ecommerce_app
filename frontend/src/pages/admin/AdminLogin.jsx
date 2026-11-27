import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { ShieldCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { getErrorMessage } from '../../api/client';
import { Alert, Button, Input } from '../../components/ui';
import { useDocumentTitle } from '../../hooks/useAsync';

/** Staff sign-in. The backend rejects customer accounts on this portal. */
export default function AdminLogin() {
  useDocumentTitle('Staff sign-in');
  const { login, sessionExpired } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [form, setForm] = useState({ email: '', password: '' });
  const [errors, setErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const update = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    const next = {};
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) next.email = 'Enter a valid email address.';
    if (!form.password) next.password = 'Enter your password.';
    setErrors(next);
    if (Object.keys(next).length) return;

    setSubmitting(true);
    setSubmitError('');
    try {
      await login({ email: form.email.trim(), password: form.password, portal: 'staff' });
      const from = location.state?.from;
      navigate(from?.startsWith('/admin') ? from : '/admin', { replace: true });
    } catch (err) {
      setSubmitError(getErrorMessage(err, 'Could not sign in.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <div className="flex items-center gap-2">
        <ShieldCheck className="h-5 w-5 text-brand-600" />
        <h1 className="text-xl font-bold text-slate-900">Staff sign-in</h1>
      </div>
      <p className="mt-1 text-sm text-slate-500">For support agents and administrators.</p>

      <form onSubmit={submit} noValidate className="mt-6 space-y-4">
        {sessionExpired && <Alert tone="warning">Your session has expired. Please sign in again.</Alert>}
        {submitError && <Alert tone="error">{submitError}</Alert>}
        <Input label="Work email" type="email" autoComplete="email" value={form.email} onChange={update('email')} error={errors.email} required />
        <Input label="Password" type="password" autoComplete="current-password" value={form.password} onChange={update('password')} error={errors.password} required />
        <Button type="submit" loading={submitting} className="w-full">Sign in to console</Button>
      </form>
      <p className="mt-6 text-center text-xs text-slate-400">
        Customer? <Link to="/login" className="font-medium text-slate-500 hover:text-slate-700">Customer sign-in</Link>
      </p>
    </>
  );
}
