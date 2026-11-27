import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Inbox, Search, ShieldAlert } from 'lucide-react';
import { useAsync, useDocumentTitle } from '../../hooks/useAsync';
import { useDebounced, useListParams } from '../../hooks/useListParams';
import { listTickets } from '../../api/admin.api';
import { Card, EmptyState, ErrorState, Input, PageHeader, PageLoader, Pagination, Select } from '../../components/ui';
import { StatusBadge, statusLabel } from '../../components/StatusBadge';
import { humanize, timeAgo } from '../../utils/format';

const opts = (kind, values) => values.map((v) => ({ value: v, label: statusLabel(kind, v) }));
const STATUS = opts('ticket', ['open', 'in_progress', 'awaiting_customer', 'escalated', 'resolved', 'closed']);
const PRIORITY = opts('priority', ['urgent', 'high', 'medium', 'low']);
const CATEGORY = ['order_issue', 'refund', 'delivery', 'product', 'account', 'general'].map((c) => ({ value: c, label: humanize(c) }));
const ASSIGNEE = [{ value: 'me', label: 'Assigned to me' }, { value: 'unassigned', label: 'Unassigned' }];
const SORT = [
  { value: 'newest', label: 'Newest first' },
  { value: 'updated', label: 'Recently updated' },
  { value: 'priority', label: 'Priority' },
  { value: 'oldest', label: 'Oldest first' },
];

export default function TicketQueue() {
  useDocumentTitle('Tickets');
  const { get, set, page } = useListParams({ sort: 'newest' });
  const [search, setSearch] = useState(get('q'));
  const q = useDebounced(search);

  useEffect(() => {
    if (q !== get('q')) set('q', q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const filters = { status: get('status'), priority: get('priority'), category: get('category'), assignedTo: get('assignedTo'), sort: get('sort'), q: get('q') };
  const query = Object.fromEntries(Object.entries({ ...filters, page, limit: 15 }).filter(([, v]) => v !== ''));
  const { status, data, error, reload } = useAsync(() => listTickets(query), [JSON.stringify(query)]);

  return (
    <>
      <PageHeader title="Tickets" description="Search, filter and pick up customer tickets." />
      <Card bodyClassName="">
        <div className="grid grid-cols-1 gap-3 border-b border-slate-100 p-4 sm:grid-cols-2 lg:grid-cols-6">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <Input aria-label="Search tickets" placeholder="Ticket no., subject, customer…" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
          </div>
          <Select aria-label="Status" value={filters.status} onChange={(e) => set('status', e.target.value)} options={STATUS} placeholder="Any status" />
          <Select aria-label="Priority" value={filters.priority} onChange={(e) => set('priority', e.target.value)} options={PRIORITY} placeholder="Any priority" />
          <Select aria-label="Category" value={filters.category} onChange={(e) => set('category', e.target.value)} options={CATEGORY} placeholder="Any category" />
          <Select aria-label="Assignee" value={filters.assignedTo} onChange={(e) => set('assignedTo', e.target.value)} options={ASSIGNEE} placeholder="Anyone" />
          <div className="sm:col-span-2 lg:col-span-1 lg:col-start-6">
            <Select aria-label="Sort" value={filters.sort} onChange={(e) => set('sort', e.target.value)} options={SORT} />
          </div>
        </div>

        {status === 'loading' && <PageLoader />}
        {status === 'error' && <div className="p-5"><ErrorState message={error} onRetry={reload} /></div>}
        {status === 'success' && data.items.length === 0 && (
          <div className="p-5"><EmptyState icon={Inbox} title="No tickets match these filters" description="Try clearing a filter or the search." /></div>
        )}
        {status === 'success' && data.items.length > 0 && (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3 font-medium">Ticket</th>
                    <th className="px-4 py-3 font-medium">Customer</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium">Priority</th>
                    <th className="px-4 py-3 font-medium">Assignee</th>
                    <th className="px-4 py-3 font-medium">Updated</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.items.map((t) => (
                    <tr key={t.id} className="hover:bg-slate-50">
                      <td className="max-w-xs px-4 py-3">
                        <Link to={`/admin/tickets/${t.id}`} className="block">
                          <span className="flex items-center gap-1.5 font-medium text-slate-900 hover:text-brand-600">
                            {t.hasOpenEscalation && <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-purple-600" aria-label="Open escalation" />}
                            <span className="truncate">{t.subject}</span>
                          </span>
                          <span className="text-xs text-slate-500">{t.ticketNumber} · {humanize(t.category)}{t.orderNumber ? ` · ${t.orderNumber}` : ''}</span>
                        </Link>
                      </td>
                      <td className="px-4 py-3"><span className="block text-slate-800">{t.customerName}</span><span className="text-xs text-slate-500">{t.customerEmail}</span></td>
                      <td className="px-4 py-3"><StatusBadge kind="ticket_staff" status={t.status} /></td>
                      <td className="px-4 py-3"><StatusBadge kind="priority" status={t.priority} /></td>
                      <td className="px-4 py-3 text-slate-600">{t.assigneeName || <span className="text-slate-400">Unassigned</span>}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">{timeAgo(t.updatedAt)}</td>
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
