import { Fragment, useState } from 'react';
import { Users as UsersIcon, ScrollText, UserPlus } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useAsync, useDocumentTitle } from '../../hooks/useAsync';
import { useListParams } from '../../hooks/useListParams';
import { createStaff, listAuditLogs, listUsers, setUserActive } from '../../api/admin.api';
import { getErrorMessage, getFieldErrors } from '../../api/client';
import { Alert, Badge, Button, Card, EmptyState, ErrorState, Input, Modal, PageHeader, PageLoader, Pagination, Select } from '../../components/ui';
import { formatDateTime, timeAgo } from '../../utils/format';

const ROLE_TONES = { customer: 'gray', agent: 'blue', admin: 'purple' };

/** Admin creates agent/admin accounts (customers self-register). */
function AddStaffModal({ onClose, onCreated }) {
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'agent' });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const update = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    const next = {};
    if (form.name.trim().length < 2) next.name = 'Enter a name';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) next.email = 'Enter a valid email';
    if (form.password.length < 12 || !/[A-Za-z]/.test(form.password) || !/[0-9]/.test(form.password)) next.password = 'At least 12 characters with a letter and a number';
    setErrors(next);
    if (Object.keys(next).length) return;
    setSaving(true);
    setError('');
    try {
      const user = await createStaff({ ...form, name: form.name.trim(), email: form.email.trim() });
      onCreated(user);
      onClose();
    } catch (err) {
      setErrors(getFieldErrors(err));
      setError(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open onClose={saving ? () => {} : onClose} title="Add staff account"
      footer={<><Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button><Button type="submit" form="staff-form" loading={saving}>Create account</Button></>}>
      <form id="staff-form" onSubmit={submit} noValidate className="space-y-4">
        {error && <Alert tone="error">{error}</Alert>}
        <Input label="Full name" value={form.name} onChange={update('name')} error={errors.name} required />
        <Input label="Work email" type="email" value={form.email} onChange={update('email')} error={errors.email} required />
        <Input label="Temporary password" type="password" autoComplete="new-password" value={form.password} onChange={update('password')} error={errors.password} hint="Share it securely; at least 12 characters with a letter and a number." required />
        <Select label="Role" value={form.role} onChange={update('role')} options={[{ value: 'agent', label: 'Support agent' }, { value: 'admin', label: 'Admin' }]} />
      </form>
    </Modal>
  );
}

/** Admin only (route + API both enforce it). */
export function UsersPage() {
  useDocumentTitle('Users');
  const { user: me } = useAuth();
  const { get, set, page } = useListParams();
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');
  const query = Object.fromEntries(Object.entries({ role: get('role'), page, limit: 20 }).filter(([, v]) => v !== ''));
  const { status, data, error, reload } = useAsync(() => listUsers(query), [JSON.stringify(query)]);

  const toggle = async (u) => {
    if (u.isActive && !window.confirm(`Deactivate ${u.name}? They will be signed out immediately.`)) return;
    setActionError('');
    try {
      await setUserActive(u.id, !u.isActive);
      setNotice(`${u.name} ${u.isActive ? 'deactivated' : 'reactivated'}.`);
      reload({ silent: true });
    } catch (err) {
      setActionError(getErrorMessage(err));
    }
  };

  return (
    <>
      <PageHeader title="Users" description="Customers register themselves; staff accounts are created here (admin only)."
        actions={<Button onClick={() => setAdding(true)}><UserPlus className="h-4 w-4" /> Add staff account</Button>} />
      {notice && <Alert tone="success" className="mb-4">{notice}</Alert>}
      {actionError && <Alert tone="error" className="mb-4">{actionError}</Alert>}
      {adding && <AddStaffModal onClose={() => setAdding(false)} onCreated={(u) => { setNotice(`${u.name} (${u.role}) can now sign in at the staff portal.`); reload({ silent: true }); }} />}
      <Card bodyClassName="" actions={<div className="w-44"><Select aria-label="Role" value={get('role')} onChange={(e) => set('role', e.target.value)} options={['customer', 'agent', 'admin'].map((r) => ({ value: r, label: r[0].toUpperCase() + r.slice(1) }))} placeholder="All roles" /></div>} title="Accounts">
        {status === 'loading' && <PageLoader />}
        {status === 'error' && <div className="p-5"><ErrorState message={error} onRetry={reload} /></div>}
        {status === 'success' && data.items.length === 0 && <div className="p-5"><EmptyState icon={UsersIcon} title="No users" /></div>}
        {status === 'success' && data.items.length > 0 && (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr><th className="px-4 py-3 font-medium">Name</th><th className="px-4 py-3 font-medium">Role</th><th className="px-4 py-3 font-medium">Status</th><th className="px-4 py-3 font-medium">Last login</th><th className="px-4 py-3 font-medium">Created</th><th className="px-4 py-3" /></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.items.map((u) => (
                    <tr key={u.id}>
                      <td className="px-4 py-3"><span className="block font-medium text-slate-900">{u.name}</span><span className="text-xs text-slate-500">{u.email}</span></td>
                      <td className="px-4 py-3"><Badge tone={ROLE_TONES[u.role]}>{u.role}</Badge></td>
                      <td className="px-4 py-3">{u.isActive ? <Badge tone="green">Active</Badge> : <Badge tone="red">Disabled</Badge>}</td>
                      <td className="px-4 py-3 text-xs text-slate-500">{u.lastLoginAt ? timeAgo(u.lastLoginAt) : 'Never'}</td>
                      <td className="px-4 py-3 text-xs text-slate-500">{formatDateTime(u.createdAt)}</td>
                      <td className="px-4 py-3 text-right">
                        {u.id !== me.id && (
                          <Button size="sm" variant={u.isActive ? 'secondary' : 'success'} onClick={() => toggle(u)}>{u.isActive ? 'Deactivate' : 'Reactivate'}</Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="px-4 pb-4"><Pagination pagination={data.pagination} onPageChange={(p) => set('page', p)} /></div>
          </>
        )}
      </Card>
    </>
  );
}

const ACTOR_TONES = { user: 'blue', ai: 'purple', system: 'gray' };

export function AuditLogPage() {
  useDocumentTitle('Audit log');
  const { get, set, page } = useListParams();
  const query = Object.fromEntries(Object.entries({ action: get('action'), actorType: get('actorType'), page, limit: 25 }).filter(([, v]) => v !== ''));
  const { status, data, error, reload } = useAsync(() => listAuditLogs(query), [JSON.stringify(query)]);

  return (
    <>
      <PageHeader title="Audit log" description="Append-only record of security and business events (admin only)." />
      <Card bodyClassName="">
        <div className="grid grid-cols-1 gap-3 border-b border-slate-100 p-4 sm:grid-cols-3">
          <Select aria-label="Action" value={get('action')} onChange={(e) => set('action', e.target.value)} options={(data?.actions || []).map((a) => ({ value: a, label: a }))} placeholder="All actions" />
          <Select aria-label="Actor" value={get('actorType')} onChange={(e) => set('actorType', e.target.value)} options={[{ value: 'user', label: 'User' }, { value: 'ai', label: 'AI agent' }, { value: 'system', label: 'System' }]} placeholder="All actors" />
        </div>
        {status === 'loading' && !data && <PageLoader />}
        {status === 'error' && <div className="p-5"><ErrorState message={error} onRetry={reload} /></div>}
        {data && data.items.length === 0 && <div className="p-5"><EmptyState icon={ScrollText} title="No events" /></div>}
        {data && data.items.length > 0 && (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr><th className="px-4 py-3 font-medium">Time</th><th className="px-4 py-3 font-medium">Actor</th><th className="px-4 py-3 font-medium">Action</th><th className="px-4 py-3 font-medium">Entity</th><th className="px-4 py-3 font-medium">Details</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.items.map((a) => (
                    <Fragment key={a.id}>
                      <tr className="align-top">
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500" title={a.requestId || ''}>{formatDateTime(a.createdAt)}</td>
                        <td className="px-4 py-3"><Badge tone={ACTOR_TONES[a.actorType]}>{a.actorType}</Badge>{a.actorName && <span className="mt-1 block text-xs text-slate-600">{a.actorName}</span>}</td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-800">{a.action}</td>
                        <td className="px-4 py-3 text-xs text-slate-600">{a.entityType}{a.entityId && <span className="block font-mono text-[11px] text-slate-400">{a.entityId.slice(0, 8)}…</span>}</td>
                        <td className="max-w-sm px-4 py-3"><code className="block truncate text-[11px] text-slate-500" title={JSON.stringify(a.metadata)}>{JSON.stringify(a.metadata)}</code></td>
                      </tr>
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="px-4 pb-4"><Pagination pagination={data.pagination} onPageChange={(p) => set('page', p)} /></div>
          </>
        )}
      </Card>
    </>
  );
}
