import { Link } from 'react-router';
import { ShieldAlert } from 'lucide-react';
import { useAsync, useDocumentTitle } from '../../hooks/useAsync';
import { useListParams } from '../../hooks/useListParams';
import { listEscalations } from '../../api/admin.api';
import { Card, EmptyState, ErrorState, PageHeader, PageLoader, Pagination, Select } from '../../components/ui';
import { StatusBadge, statusLabel } from '../../components/StatusBadge';
import { formatINR, humanize, timeAgo } from '../../utils/format';

const STATUS = [
  { value: 'active', label: 'Needs review (open + info requested)' },
  { value: 'open', label: 'Open' },
  { value: 'info_requested', label: 'Info requested' },
  { value: 'resolved', label: 'Resolved' },
];
const PRIORITY = ['urgent', 'high', 'medium', 'low'].map((p) => ({ value: p, label: statusLabel('priority', p) }));
const REASON = ['refund_above_limit', 'customer_request', 'policy_exception', 'ai_unable_to_resolve', 'other'].map((r) => ({ value: r, label: humanize(r) }));

export default function Escalations() {
  useDocumentTitle('Escalations');
  const { get, set, page } = useListParams({ status: 'active' });
  const query = Object.fromEntries(Object.entries({ status: get('status'), priority: get('priority'), reason: get('reason'), page, limit: 15 }).filter(([, v]) => v !== ''));
  const { status, data, error, reload } = useAsync(() => listEscalations(query), [JSON.stringify(query)]);

  return (
    <>
      <PageHeader title="Escalations" description="Cases the AI handed to humans — including refunds above ₹5,000 awaiting approval." />
      <Card bodyClassName="">
        <div className="grid grid-cols-1 gap-3 border-b border-slate-100 p-4 sm:grid-cols-3">
          <Select aria-label="Status" value={get('status')} onChange={(e) => set('status', e.target.value)} options={STATUS} placeholder="All" />
          <Select aria-label="Priority" value={get('priority')} onChange={(e) => set('priority', e.target.value)} options={PRIORITY} placeholder="Any priority" />
          <Select aria-label="Reason" value={get('reason')} onChange={(e) => set('reason', e.target.value)} options={REASON} placeholder="Any reason" />
        </div>
        {status === 'loading' && <PageLoader />}
        {status === 'error' && <div className="p-5"><ErrorState message={error} onRetry={reload} /></div>}
        {status === 'success' && data.items.length === 0 && (
          <div className="p-5"><EmptyState icon={ShieldAlert} title="No escalations here" description="Nothing matches these filters." /></div>
        )}
        {status === 'success' && data.items.length > 0 && (
          <>
            <ul className="divide-y divide-slate-100">
              {data.items.map((e) => (
                <li key={e.id}>
                  <Link to={`/admin/escalations/${e.id}`} className="block px-5 py-4 hover:bg-slate-50">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusBadge kind="priority" status={e.priority} />
                        <span className="font-medium text-slate-900">{e.ticketNumber}</span>
                        <span className="text-sm text-slate-600">{e.customerName}</span>
                        {e.orderNumber && <span className="text-xs text-slate-400">{e.orderNumber}</span>}
                      </div>
                      <div className="flex items-center gap-2">
                        {e.refundAmountPaise && <span className="text-sm font-semibold text-slate-900">{formatINR(e.refundAmountPaise)}</span>}
                        <StatusBadge kind="escalation" status={e.status} />
                      </div>
                    </div>
                    <p className="mt-1 line-clamp-2 text-sm text-slate-600">{e.summary}</p>
                    <p className="mt-1 text-xs text-slate-400">{humanize(e.reason)} · raised by {e.createdByType} · {timeAgo(e.createdAt)}</p>
                  </Link>
                </li>
              ))}
            </ul>
            <div className="px-5 pb-4"><Pagination pagination={data.pagination} onPageChange={(p) => set('page', p)} /></div>
          </>
        )}
      </Card>
    </>
  );
}
