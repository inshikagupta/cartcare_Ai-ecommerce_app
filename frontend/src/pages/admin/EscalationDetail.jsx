import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { CheckCircle2, HelpCircle, XCircle } from 'lucide-react';
import { useAsync, useDocumentTitle } from '../../hooks/useAsync';
import { decideEscalation, getEscalation } from '../../api/admin.api';
import { Alert, Button, Card, DetailList, ErrorState, PageHeader, PageLoader } from '../../components/ui';
import { StatusBadge } from '../../components/StatusBadge';
import { OrderContextCard } from '../../components/admin/OrderContextCard';
import { DecisionModal, DECISIONS } from '../../components/admin/DecisionModal';
import { formatDateTime, formatINR, humanize } from '../../utils/format';

export default function EscalationDetail() {
  const { id } = useParams();
  const { status, data: e, error, reload } = useAsync(() => getEscalation(id), [id]);
  const [decision, setDecision] = useState(null);
  const [notice, setNotice] = useState('');
  useDocumentTitle(e ? `Escalation · ${e.ticketNumber}` : 'Escalation');

  if (status === 'loading' && !e) return <PageLoader />;
  if (!e) return <ErrorState message={error} onRetry={reload} />;

  const isRefund = Boolean(e.refundId);
  const open = e.status !== 'resolved';
  const config = decision && {
    ...DECISIONS[decision],
    ...(!isRefund && decision !== 'request_info'
      ? { title: decision === 'approve' ? 'Accept escalation' : 'Reject escalation', confirmLabel: decision === 'approve' ? 'Accept & take over' : 'Reject', noteRequired: decision === 'reject', noteLabel: 'Note', noteHint: 'Saved as an internal note.' }
      : {}),
  };

  return (
    <>
      <PageHeader
        backTo="/admin/escalations"
        backLabel="Escalation queue"
        title={`${isRefund ? 'Refund approval' : 'Escalation'} · ${e.ticketNumber}`}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge kind="escalation" status={e.status} /> <StatusBadge kind="priority" status={e.priority} /> {humanize(e.reason)} · raised by {e.createdByType} {formatDateTime(e.createdAt)}
          </span>
        }
        actions={<Link to={`/admin/tickets/${e.ticketId}`} className="text-sm font-medium text-brand-600">Open ticket & conversation →</Link>}
      />

      {notice && <Alert tone="success" className="mb-4">{notice}</Alert>}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title="Summary">
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{e.summary}</p>
          </Card>

          <Card title="Decision">
            {open ? (
              <div className="space-y-4">
                {isRefund && (
                  <Alert tone="info">
                    Approving pays <strong>{formatINR(e.refundAmountPaise)}</strong> through the (simulated) payment system. The backend re-checks ownership, balance and the return window (as of the request date) before paying.
                  </Alert>
                )}
                {e.status === 'info_requested' && <Alert tone="warning">Waiting for the customer to answer your question. You can still decide now.</Alert>}
                <div className="flex flex-wrap gap-2">
                  <Button variant="success" onClick={() => setDecision('approve')}><CheckCircle2 className="h-4 w-4" /> {isRefund ? 'Approve refund' : 'Accept & take over'}</Button>
                  <Button variant="danger" onClick={() => setDecision('reject')}><XCircle className="h-4 w-4" /> {isRefund ? 'Reject refund' : 'Reject'}</Button>
                  <Button variant="secondary" onClick={() => setDecision('request_info')}><HelpCircle className="h-4 w-4" /> Request more info</Button>
                </div>
              </div>
            ) : (
              <DetailList
                items={[
                  { label: 'Decision', value: humanize(e.decision) },
                  { label: 'Decided by', value: e.decidedByName || '—' },
                  { label: 'When', value: formatDateTime(e.decidedAt) },
                  { label: 'Note', value: e.decisionNote || '—' },
                ]}
              />
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <Card title="Customer & refund">
            <DetailList
              items={[
                { label: 'Customer', value: <>{e.customerName}<br /><span className="text-xs text-slate-500">{e.customerEmail}</span></> },
                { label: 'Ticket', value: <Link to={`/admin/tickets/${e.ticketId}`} className="text-brand-600">{e.ticketNumber}</Link> },
                ...(isRefund
                  ? [
                      { label: 'Refund amount', value: <strong>{formatINR(e.refundAmountPaise)}</strong> },
                      { label: 'Refund status', value: <StatusBadge kind="refund" status={e.refundStatus} /> },
                    ]
                  : []),
              ]}
            />
          </Card>
          <OrderContextCard order={e.order} />
        </div>
      </div>

      {config && (
        <DecisionModal
          open
          onClose={() => setDecision(null)}
          {...config}
          description={isRefund ? <>Refund of <strong>{formatINR(e.refundAmountPaise)}</strong> for {e.orderNumber} ({e.customerName}).</> : null}
          onConfirm={async (note) => {
            await decideEscalation(e.id, { decision, note });
            setNotice(decision === 'request_info' ? 'Question sent to the customer.' : 'Decision saved.');
            await reload({ silent: true });
          }}
        />
      )}
    </>
  );
}
