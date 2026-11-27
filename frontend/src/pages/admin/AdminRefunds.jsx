import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { ReceiptIndianRupee, Search } from 'lucide-react';
import { useAsync, useDocumentTitle } from '../../hooks/useAsync';
import { useDebounced, useListParams } from '../../hooks/useListParams';
import { approveRefund, listRefunds, rejectRefund } from '../../api/admin.api';
import { Alert, Button, Card, EmptyState, ErrorState, Input, PageHeader, PageLoader, Pagination, Select } from '../../components/ui';
import { StatusBadge, statusLabel } from '../../components/StatusBadge';
import { DecisionModal, DECISIONS } from '../../components/admin/DecisionModal';
import { formatDateTime, formatINR } from '../../utils/format';

const STATUS = ['pending_review', 'approved', 'completed', 'rejected', 'failed'].map((s) => ({ value: s, label: statusLabel('refund', s) }));

export default function AdminRefunds() {
  useDocumentTitle('Refunds');
  const { get, set, page } = useListParams();
  const [search, setSearch] = useState(get('q'));
  const q = useDebounced(search);
  const [decision, setDecision] = useState(null); // { refund, type }
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (q !== get('q')) set('q', q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const query = Object.fromEntries(Object.entries({ status: get('status'), q: get('q'), page, limit: 15 }).filter(([, v]) => v !== ''));
  const { status, data, error, reload } = useAsync(() => listRefunds(query), [JSON.stringify(query)]);

  return (
    <>
      <PageHeader title="Refunds" description="All refund requests. Pending requests (above ₹5,000) need a decision." />
      {notice && <Alert tone="success" className="mb-4">{notice}</Alert>}
      <Card bodyClassName="">
        <div className="grid grid-cols-1 gap-3 border-b border-slate-100 p-4 sm:grid-cols-3">
          <div className="relative sm:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <Input aria-label="Search refunds" placeholder="Order no., ticket no., customer…" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
          </div>
          <Select aria-label="Status" value={get('status')} onChange={(e) => set('status', e.target.value)} options={STATUS} placeholder="All statuses" />
        </div>

        {status === 'loading' && <PageLoader />}
        {status === 'error' && <div className="p-5"><ErrorState message={error} onRetry={reload} /></div>}
        {status === 'success' && data.items.length === 0 && <div className="p-5"><EmptyState icon={ReceiptIndianRupee} title="No refunds found" /></div>}
        {status === 'success' && data.items.length > 0 && (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3 font-medium">Amount</th>
                    <th className="px-4 py-3 font-medium">Order / ticket</th>
                    <th className="px-4 py-3 font-medium">Customer</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium">Requested</th>
                    <th className="px-4 py-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.items.map((r) => (
                    <tr key={r.id} className="align-top hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <span className="font-semibold text-slate-900">{formatINR(r.amountPaise)}</span>
                        <span className="mt-0.5 block max-w-[14rem] truncate text-xs text-slate-500" title={r.reason}>“{r.reason}”</span>
                      </td>
                      <td className="px-4 py-3">
                        <Link to={`/admin/orders/${r.orderNumber}`} className="font-medium text-brand-600">{r.orderNumber}</Link>
                        {r.ticketId && <Link to={`/admin/tickets/${r.ticketId}`} className="block text-xs text-slate-500 hover:text-slate-700">{r.ticketNumber}</Link>}
                      </td>
                      <td className="px-4 py-3"><span className="block">{r.customerName}</span><span className="text-xs text-slate-500">via {r.source === 'ai_agent' ? 'AI chat' : 'refund form'}</span></td>
                      <td className="px-4 py-3">
                        <StatusBadge kind="refund" status={r.status} />
                        {r.reviewedByName && <span className="mt-1 block text-xs text-slate-500">by {r.reviewedByName}</span>}
                        {r.gatewayReference && <span className="mt-1 block font-mono text-[11px] text-slate-500">{r.gatewayReference}</span>}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">{formatDateTime(r.createdAt)}</td>
                      <td className="px-4 py-3 text-right">
                        {r.status === 'pending_review' ? (
                          <div className="flex justify-end gap-2">
                            <Button size="sm" variant="success" onClick={() => setDecision({ refund: r, type: 'approve' })}>Approve</Button>
                            <Button size="sm" variant="danger" onClick={() => setDecision({ refund: r, type: 'reject' })}>Reject</Button>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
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

      {decision && (
        <DecisionModal
          open
          onClose={() => setDecision(null)}
          {...DECISIONS[decision.type]}
          description={<>Refund of <strong>{formatINR(decision.refund.amountPaise)}</strong> for {decision.refund.orderNumber} ({decision.refund.customerName}).</>}
          onConfirm={async (note) => {
            const updated = decision.type === 'approve' ? await approveRefund(decision.refund.id, note) : await rejectRefund(decision.refund.id, note);
            setNotice(`Refund ${formatINR(updated.amountPaise)} for ${updated.orderNumber} is now "${statusLabel('refund', updated.status)}".`);
            await reload({ silent: true });
          }}
        />
      )}
    </>
  );
}
