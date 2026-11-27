import { Fragment, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { Lock, ShieldAlert, StickyNote } from 'lucide-react';
import { useAsync, useDocumentTitle } from '../../hooks/useAsync';
import { addNote, decideEscalation, getTicket, listStaff, replyToTicket, updateTicket } from '../../api/admin.api';
import { getErrorMessage } from '../../api/client';
import { Alert, Button, Card, ErrorState, PageHeader, PageLoader, Select, Textarea } from '../../components/ui';
import { StatusBadge, statusLabel } from '../../components/StatusBadge';
import { StaffMessage } from '../../components/chat/StaffMessage';
import { OrderContextCard } from '../../components/admin/OrderContextCard';
import { DecisionModal, DECISIONS } from '../../components/admin/DecisionModal';
import { formatDate, formatDateTime, formatINR, humanize, timeAgo } from '../../utils/format';

const PRIORITIES = ['low', 'medium', 'high', 'urgent'].map((p) => ({ value: p, label: statusLabel('priority', p) }));

function Controls({ ticket, staff, onSaved }) {
  const [form, setForm] = useState({ status: ticket.status, priority: ticket.priority, assignedTo: ticket.assignedTo || '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setForm({ status: ticket.status, priority: ticket.priority, assignedTo: ticket.assignedTo || '' });
  }, [ticket.status, ticket.priority, ticket.assignedTo]);

  const changes = {};
  if (form.status !== ticket.status) changes.status = form.status;
  if (form.priority !== ticket.priority) changes.priority = form.priority;
  if ((form.assignedTo || null) !== (ticket.assignedTo || null)) changes.assignedTo = form.assignedTo || null;
  const dirty = Object.keys(changes).length > 0;

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      onSaved(await updateTicket(ticket.id, changes));
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  // Only the transitions the backend allows (from the API response).
  const statusOptions = [ticket.status, ...ticket.allowedStatuses].map((s) => ({ value: s, label: statusLabel('ticket_staff', s) }));
  const staffOptions = staff.map((s) => ({ value: s.id, label: `${s.name} (${s.role})` }));

  return (
    <Card title="Ticket controls">
      <div className="space-y-4">
        {error && <Alert tone="error">{error}</Alert>}
        {ticket.hasOpenEscalation && (
          <Alert tone="info"><Lock className="mr-1 inline h-3.5 w-3.5" />Status is locked until the open escalation is decided.</Alert>
        )}
        <Select label="Status" value={form.status} onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))} options={statusOptions} disabled={ticket.allowedStatuses.length === 0} />
        <Select label="Priority" value={form.priority} onChange={(e) => setForm((f) => ({ ...f, priority: e.target.value }))} options={PRIORITIES} />
        <Select label="Assignee" value={form.assignedTo} onChange={(e) => setForm((f) => ({ ...f, assignedTo: e.target.value }))} options={staffOptions} placeholder="Unassigned" />
        <Button className="w-full" disabled={!dirty} loading={saving} onClick={save}>Save changes</Button>
      </div>
    </Card>
  );
}

function ReplyBox({ ticket, onSent }) {
  const [content, setContent] = useState('');
  const [awaitingCustomer, setAwaitingCustomer] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const closed = ticket.status === 'closed';

  const send = async (e) => {
    e.preventDefault();
    if (!content.trim()) return;
    setSending(true);
    setError('');
    try {
      await replyToTicket(ticket.id, { content: content.trim(), awaitingCustomer });
      setContent('');
      setAwaitingCustomer(false);
      onSent();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSending(false);
    }
  };

  return (
    <form onSubmit={send} className="space-y-2 border-t border-slate-200 bg-white p-4">
      {error && <Alert tone="error">{error}</Alert>}
      <Textarea aria-label="Reply to customer" rows={3} value={content} onChange={(e) => setContent(e.target.value)} maxLength={4000} disabled={closed}
        placeholder={closed ? 'This ticket is closed' : `Reply to ${ticket.customerName} (visible to the customer)…`} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={awaitingCustomer} onChange={(e) => setAwaitingCustomer(e.target.checked)} disabled={closed} className="h-4 w-4 rounded border-slate-300 text-brand-600" />
          Ask customer for more information
        </label>
        <Button type="submit" loading={sending} disabled={closed || !content.trim()}>Send reply</Button>
      </div>
    </form>
  );
}

function Notes({ ticket, onAdded }) {
  const [body, setBody] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    if (!body.trim()) return;
    setSaving(true);
    setError('');
    try {
      await addNote(ticket.id, body.trim());
      setBody('');
      onAdded();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card title="Internal notes" description="Visible to staff only">
      {ticket.notes.length === 0 ? (
        <p className="text-sm text-slate-500">No notes yet.</p>
      ) : (
        <ul className="space-y-3">
          {ticket.notes.map((n) => (
            <li key={n.id} className="rounded-lg border border-amber-200 bg-amber-50 p-3">
              <p className="whitespace-pre-wrap break-words text-sm text-slate-800">{n.body}</p>
              <p className="mt-1 text-xs text-slate-500">{n.authorName} · {formatDateTime(n.createdAt)}</p>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={submit} className="mt-4 space-y-2">
        {error && <Alert tone="error">{error}</Alert>}
        <Textarea aria-label="New internal note" rows={2} value={body} onChange={(e) => setBody(e.target.value)} maxLength={5000} placeholder="Add an internal note…" />
        <Button type="submit" variant="secondary" size="sm" loading={saving} disabled={!body.trim()}><StickyNote className="h-4 w-4" /> Add note</Button>
      </form>
    </Card>
  );
}

function Escalations({ ticket, onDecided }) {
  const [decision, setDecision] = useState(null); // { escalation, type }
  if (ticket.escalations.length === 0) return null;

  return (
    <Card title="Escalations">
      <ul className="space-y-4">
        {ticket.escalations.map((e) => (
          <li key={e.id} className="rounded-lg border border-purple-200 bg-purple-50/50 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge kind="escalation" status={e.status} />
              <StatusBadge kind="priority" status={e.priority} />
              <span className="text-xs text-slate-500">{humanize(e.reason)} · by {e.createdByType} · {timeAgo(e.createdAt)}</span>
            </div>
            <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">{e.summary}</p>
            {e.decision && (
              <p className="mt-2 text-xs text-slate-600">
                Last decision: <strong>{humanize(e.decision)}</strong> by {e.decidedByName} {e.decidedAt && `· ${formatDateTime(e.decidedAt)}`}
                {e.decisionNote && <> — “{e.decisionNote}”</>}
              </p>
            )}
            {e.status !== 'resolved' && (
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="sm" variant="success" onClick={() => setDecision({ escalation: e, type: 'approve' })}>{e.refundId ? 'Approve refund' : 'Accept'}</Button>
                <Button size="sm" variant="danger" onClick={() => setDecision({ escalation: e, type: 'reject' })}>{e.refundId ? 'Reject refund' : 'Reject'}</Button>
                <Button size="sm" variant="secondary" onClick={() => setDecision({ escalation: e, type: 'request_info' })}>Request info</Button>
                <Link to={`/admin/escalations/${e.id}`} className="self-center text-xs font-medium text-brand-600">Open review page</Link>
              </div>
            )}
          </li>
        ))}
      </ul>
      {decision && (
        <DecisionModal
          open
          onClose={() => setDecision(null)}
          {...DECISIONS[decision.type]}
          {...(!decision.escalation.refundId && decision.type !== 'request_info'
            ? { title: decision.type === 'approve' ? 'Accept escalation' : 'Reject escalation', confirmLabel: decision.type === 'approve' ? 'Accept' : 'Reject', noteRequired: decision.type === 'reject', noteLabel: 'Note', noteHint: 'Saved as an internal note.' }
            : {})}
          description={decision.escalation.refundAmountPaise ? <>Refund of <strong>{formatINR(decision.escalation.refundAmountPaise)}</strong> for {decision.escalation.orderNumber}.</> : null}
          onConfirm={async (note) => {
            await decideEscalation(decision.escalation.id, { decision: decision.type, note });
            onDecided();
          }}
        />
      )}
    </Card>
  );
}

export default function AdminTicketDetail() {
  const { id } = useParams();
  const { status, data: ticket, error, reload, setData } = useAsync(() => getTicket(id), [id]);
  const staff = useAsync(() => listStaff(), []);
  const scrollRef = useRef(null);
  useDocumentTitle(ticket?.ticketNumber || 'Ticket');

  // Poll for new customer messages / AI activity.
  useEffect(() => {
    const t = setInterval(() => document.visibilityState === 'visible' && reload({ silent: true }), 15000);
    return () => clearInterval(t);
  }, [reload]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight });
  }, [ticket?.messages.length]);

  if (status === 'loading' && !ticket) return <PageLoader />;
  if (!ticket) {
    return (
      <>
        <PageHeader title="Ticket" backTo="/admin/tickets" backLabel="All tickets" />
        <ErrorState message={error} onRetry={reload} />
      </>
    );
  }

  const refresh = () => reload({ silent: true });
  const injectionCount = ticket.messages.filter((m) => m.metadata?.injectionSuspected).length;
  const toolCount = ticket.messages.filter((m) => m.senderType === 'tool').length;

  return (
    <>
      <PageHeader
        backTo="/admin/tickets"
        backLabel="All tickets"
        title={ticket.subject}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge kind="ticket_staff" status={ticket.status} />
            <StatusBadge kind="priority" status={ticket.priority} />
            {ticket.ticketNumber} · {humanize(ticket.category)} · opened {formatDate(ticket.createdAt)} · {ticket.assigneeName ? `assigned to ${ticket.assigneeName}` : 'unassigned'}
          </span>
        }
      />

      {injectionCount > 0 && (
        <Alert tone="warning" className="mb-4" title={`${injectionCount} message(s) flagged as possible prompt injection`}>
          The backend still enforced all rules. Review the flagged messages and tool calls below.
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <section className="flex h-[75vh] min-h-[28rem] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm xl:col-span-2" aria-label="Conversation">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 text-sm">
            <span className="font-medium text-slate-700">Conversation with {ticket.customerName}</span>
            <span className="text-xs text-slate-500">{ticket.messages.length} entries · {toolCount} AI tool calls (expand to inspect)</span>
          </div>
          <div ref={scrollRef} className="min-h-0 flex-1 space-y-4 overflow-y-auto bg-slate-50/60 p-4">
            {ticket.messages.map((m) => (
              <Fragment key={m.id}><StaffMessage message={m} customerName={ticket.customerName} /></Fragment>
            ))}
          </div>
          <ReplyBox ticket={ticket} onSent={refresh} />
        </section>

        <div className="space-y-6">
          <Controls ticket={ticket} staff={staff.data || []} onSaved={setData} />
          <Card title="Customer">
            <p className="text-sm font-medium text-slate-900">{ticket.customerName}</p>
            <p className="text-sm text-slate-500">{ticket.customerEmail}</p>
          </Card>
          <Escalations ticket={ticket} onDecided={refresh} />
          {ticket.refunds.length > 0 && (
            <Card title="Refunds on this ticket" bodyClassName="">
              <ul className="divide-y divide-slate-100">
                {ticket.refunds.map((r) => (
                  <li key={r.id} className="px-5 py-3 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium">{formatINR(r.amountPaise)}</span>
                      <StatusBadge kind="refund" status={r.status} />
                    </div>
                    <p className="text-xs text-slate-500">via {r.source === 'ai_agent' ? 'AI chat' : 'refund form'} · {timeAgo(r.createdAt)}{r.gatewayReference ? ` · ${r.gatewayReference}` : ''}</p>
                    {r.reviewNote && <p className="mt-1 text-xs text-slate-600">Note: {r.reviewNote}</p>}
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <OrderContextCard order={ticket.order} title="Linked order" />
          <Notes ticket={ticket} onAdded={refresh} />
          {!ticket.order && (
            <Card><p className="flex items-center gap-2 text-sm text-slate-500"><ShieldAlert className="h-4 w-4" /> No order linked to this ticket.</p></Card>
          )}
        </div>
      </div>
    </>
  );
}
