import { Link, useSearchParams } from 'react-router';
import { LifeBuoy, Plus } from 'lucide-react';
import { useAsync, useDocumentTitle } from '../../hooks/useAsync';
import { listTickets } from '../../api/tickets.api';
import { Card, EmptyState, ErrorState, LinkButton, PageHeader, PageLoader, Pagination, Select } from '../../components/ui';
import { StatusBadge, statusLabel } from '../../components/StatusBadge';
import { humanize, timeAgo } from '../../utils/format';

const STATUSES = ['open', 'in_progress', 'awaiting_customer', 'escalated', 'resolved', 'closed'];

export default function Tickets() {
  useDocumentTitle('Support tickets');
  const [params, setParams] = useSearchParams();
  const page = Number(params.get('page')) || 1;
  const status = params.get('status') || '';
  const { status: loadStatus, data, error, reload } = useAsync(
    () => listTickets({ page, limit: 10, ...(status ? { status } : {}) }),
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
      <PageHeader
        title="Support tickets"
        description="Your conversations with CartCare and our support team."
        actions={<LinkButton to="/tickets/new"><Plus className="h-4 w-4" /> New ticket</LinkButton>}
      />
      <Card
        title="History"
        bodyClassName=""
        actions={
          <div className="w-52">
            <Select aria-label="Filter by status" value={status} onChange={(e) => setFilter('status', e.target.value)} options={STATUSES.map((s) => ({ value: s, label: statusLabel('ticket', s) }))} placeholder="All statuses" />
          </div>
        }
      >
        {loadStatus === 'loading' && <PageLoader />}
        {loadStatus === 'error' && <div className="p-5"><ErrorState message={error} onRetry={reload} /></div>}
        {loadStatus === 'success' && data.items.length === 0 && (
          <div className="p-5">
            <EmptyState
              icon={LifeBuoy}
              title={status ? 'No tickets with this status' : 'No support tickets yet'}
              description="Start a chat with CartCare or create a ticket if you need help."
              action={!status && <LinkButton to="/chat">Chat with CartCare</LinkButton>}
            />
          </div>
        )}
        {loadStatus === 'success' && data.items.length > 0 && (
          <>
            <ul className="divide-y divide-slate-100">
              {data.items.map((t) => (
                <li key={t.id}>
                  <Link to={`/tickets/${t.id}`} className="block px-5 py-4 hover:bg-slate-50">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate font-medium text-slate-900">{t.subject}</p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {t.ticketNumber} · {humanize(t.category)}
                          {t.orderNumber && ` · ${t.orderNumber}`}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-xs text-slate-400">{timeAgo(t.lastMessageAt || t.updatedAt)}</span>
                        <StatusBadge kind="ticket" status={t.status} />
                      </div>
                    </div>
                    {t.lastMessagePreview && <p className="mt-2 line-clamp-1 text-sm text-slate-600">{t.lastMessagePreview}</p>}
                  </Link>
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
