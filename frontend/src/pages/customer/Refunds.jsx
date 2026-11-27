import { Link, useSearchParams } from 'react-router';
import { ReceiptIndianRupee } from 'lucide-react';
import { useAsync, useDocumentTitle } from '../../hooks/useAsync';
import { listRefunds } from '../../api/refunds.api';
import { Card, EmptyState, ErrorState, LinkButton, PageHeader, PageLoader, Pagination, Select } from '../../components/ui';
import { StatusBadge, statusLabel } from '../../components/StatusBadge';
import { formatDateTime, formatINR } from '../../utils/format';

const STATUSES = ['pending_review', 'approved', 'completed', 'rejected', 'failed'];

/** What each status means for the customer. */
function StatusExplanation({ refund }) {
  switch (refund.status) {
    case 'pending_review':
      return <p className="text-xs text-amber-800">A support specialist is reviewing this request (refunds above ₹5,000 need approval).</p>;
    case 'approved':
      return <p className="text-xs text-blue-800">Approved — the payment is being processed.</p>;
    case 'completed':
      return <p className="text-xs text-emerald-800">Refunded to your original payment method{refund.processedAt ? ` on ${formatDateTime(refund.processedAt)}` : ''}. Ref <span className="font-mono">{refund.gatewayReference}</span></p>;
    case 'rejected':
      return <p className="text-xs text-red-700">Not approved{refund.decisionNote ? `: ${refund.decisionNote}` : '.'}</p>;
    case 'failed':
      return <p className="text-xs text-red-700">The payment system couldn't process this refund. No money was moved — you can request it again.</p>;
    default:
      return null;
  }
}

export default function Refunds() {
  useDocumentTitle('Refunds');
  const [params, setParams] = useSearchParams();
  const page = Number(params.get('page')) || 1;
  const status = params.get('status') || '';
  const { status: loadStatus, data, error, reload } = useAsync(
    () => listRefunds({ page, limit: 10, ...(status ? { status } : {}) }),
    [page, status]
  );

  const setFilter = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== 'page') next.delete('page');
    setParams(next);
  };

  return (
    <>
      <PageHeader title="Refunds" description="Track every refund request and its progress." />
      <Card
        title="Refund requests"
        bodyClassName=""
        actions={
          <div className="w-52">
            <Select aria-label="Filter by status" value={status} onChange={(e) => setFilter('status', e.target.value)} options={STATUSES.map((s) => ({ value: s, label: statusLabel('refund', s) }))} placeholder="All statuses" />
          </div>
        }
      >
        {loadStatus === 'loading' && <PageLoader />}
        {loadStatus === 'error' && <div className="p-5"><ErrorState message={error} onRetry={reload} /></div>}
        {loadStatus === 'success' && data.items.length === 0 && (
          <div className="p-5">
            <EmptyState
              icon={ReceiptIndianRupee}
              title={status ? 'No refunds with this status' : 'No refund requests yet'}
              description="You can request a refund from an order's page or by asking CartCare."
              action={!status && <LinkButton to="/orders" variant="secondary">Go to orders</LinkButton>}
            />
          </div>
        )}
        {loadStatus === 'success' && data.items.length > 0 && (
          <>
            <ul className="divide-y divide-slate-100">
              {data.items.map((r) => (
                <li key={r.id} className="px-5 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-base font-semibold text-slate-900">{formatINR(r.amountPaise)}</p>
                      <p className="text-xs text-slate-500">
                        <Link to={`/orders/${r.orderNumber}`} className="font-medium text-brand-600">{r.orderNumber}</Link>
                        {r.ticketId && <> · <Link to={`/tickets/${r.ticketId}`} className="hover:text-slate-700">{r.ticketNumber}</Link></>}
                        {' · '}requested {formatDateTime(r.createdAt)} via {r.source === 'ai_agent' ? 'chat' : 'refund form'}
                      </p>
                    </div>
                    <StatusBadge kind="refund" status={r.status} />
                  </div>
                  <p className="mt-2 text-sm text-slate-600">“{r.reason}”</p>
                  <div className="mt-1"><StatusExplanation refund={r} /></div>
                </li>
              ))}
            </ul>
            <div className="px-5 pb-4">
              <Pagination pagination={data.pagination} onPageChange={(p) => setFilter('page', String(p))} />
            </div>
          </>
        )}
      </Card>
    </>
  );
}
