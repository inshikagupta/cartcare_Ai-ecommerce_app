import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useAuth } from '../../context/AuthContext';
import { getErrorMessage, getFieldErrors } from '../../api/client';
import { Alert, Button, Input } from '../../components/ui';
import { useDocumentTitle } from '../../hooks/useAsync';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Mirrors the backend rules for instant feedback; the backend still validates.
function validate({ name, email, password, confirm }) {
  const errors = {};
  if (name.trim().length < 2) errors.name = 'Enter your name (at least 2 characters).';
  if (!EMAIL_RE.test(email.trim())) errors.email = 'Enter a valid email address.';
  if (password.length < 8) errors.password = 'Use at least 8 characters.';
  else if (password.length > 72) errors.password = 'Use at most 72 characters.';
  else if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) errors.password = 'Include at least one letter and one number.';
  if (confirm !== password) errors.confirm = 'Passwords do not match.';
  return errors;
}

export default function Register() {
  useDocumentTitle('Create account');
  const { register } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', email: '', password: '', confirm: '' });
  const [errors, setErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const update = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    const next = validate(form);
    setErrors(next);
    if (Object.keys(next).length) return;

    setSubmitting(true);
    setSubmitError('');
    try {
      await register({ name: form.name.trim(), email: form.email.trim(), password: form.password });
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setErrors(getFieldErrors(err));
      setSubmitError(getErrorMessage(err, 'Could not create your account.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <h1 className="text-xl font-bold text-slate-900">Create your account</h1>
      <p className="mt-1 text-sm text-slate-500">Get help with your orders in minutes.</p>

      <form onSubmit={submit} noValidate className="mt-6 space-y-4">
        {submitError && <Alert tone="error">{submitError}</Alert>}
        <Input label="Full name" autoComplete="name" value={form.name} onChange={update('name')} error={errors.name} required />
        <Input label="Email" type="email" autoComplete="email" value={form.email} onChange={update('email')} error={errors.email} required />
        <Input label="Password" type="password" autoComplete="new-password" value={form.password} onChange={update('password')} error={errors.password} hint="At least 8 characters, with a letter and a number." required />
        <Input label="Confirm password" type="password" autoComplete="new-password" value={form.confirm} onChange={update('confirm')} error={errors.confirm} required />
        <Button type="submit" loading={submitting} className="w-full">Create account</Button>
      </form>

      <p className="mt-6 text-center text-sm text-slate-500">
        Already have an account?{' '}
        <Link to="/login" className="font-medium text-brand-600 hover:text-brand-700">Sign in</Link>
      </p>
    </>
  );
}
