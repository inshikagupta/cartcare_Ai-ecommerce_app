import { useEffect } from 'react';
import { Link } from 'react-router';
import { AlertTriangle, ChevronRight, Clock, Inbox, ReceiptIndianRupee, ShieldAlert, UserX } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useAsync, useDocumentTitle } from '../../hooks/useAsync';
import { getDashboardStats, listEscalations, listTickets } from '../../api/admin.api';
import { Card, EmptyState, ErrorState, PageHeader, PageLoader } from '../../components/ui';
import { StatusBadge } from '../../components/StatusBadge';
import { formatINR, humanize, timeAgo } from '../../utils/format';

const STATUS_BARS = [
  ['open', 'Open', 'bg-blue-500'],
  ['inProgress', 'In progress', 'bg-indigo-500'],
  ['awaitingCustomer', 'Awaiting customer', 'bg-amber-400'],
  ['escalated', 'Escalated', 'bg-purple-500'],
  ['resolved', 'Resolved', 'bg-emerald-500'],
  ['closed', 'Closed', 'bg-slate-400'],
];

function Stat({ icon: Icon, label, value, to, tone }) {
  return (
    <Link to={to} className="group rounded-xl border border-slate-200 bg-white p-4 shadow-sm hover:border-brand-200">
      <div className="flex items-center justify-between">
        <span className={`rounded-lg p-2 ${tone}`}><Icon className="h-4 w-4" /></span>
        <ChevronRight className="h-4 w-4 text-slate-300 group-hover:text-brand-500" />
      </div>
      <p className="mt-3 text-2xl font-bold text-slate-900">{value}</p>
      <p className="text-xs text-slate-500">{label}</p>
    </Link>
  );
}

export default function AdminDashboard() {
  useDocumentTitle('Support dashboard');
  const { user } = useAuth();
  const { status, data, error, reload } = useAsync(async () => {
    const [stats, escalations, mine] = await Promise.all([
      getDashboardStats(),
      listEscalations({ status: 'active', limit: 5 }),
      listTickets({ assignedTo: 'me', limit: 5, sort: 'updated' }),
    ]);
    return { stats, escalations, mine };
  }, []);

  // Live-ish dashboard: refresh every minute.
  useEffect(() => {
    const t = setInterval(() => document.visibilityState === 'visible' && reload({ silent: true }), 60000);
    return () => clearInterval(t);
  }, [reload]);

  if (status === 'loading' && !data) return <PageLoader />;
  if (!data) return <ErrorState message={error} onRetry={reload} />;
  const { stats, escalations, mine } = data;

  return (
    <>
      <PageHeader title={`Welcome, ${user.name.split(' ')[0]}`} description="Ticket statistics and what needs attention now." />

      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        <Stat icon={Inbox} label="Open tickets" value={stats.open + stats.inProgress} to="/admin/tickets?status=open" tone="bg-blue-50 text-blue-600" />
        <Stat icon={UserX} label="Unassigned" value={stats.unassigned} to="/admin/tickets?assignedTo=unassigned" tone="bg-slate-100 text-slate-600" />
        <Stat icon={AlertTriangle} label="High / urgent open" value={stats.highPriorityOpen} to="/admin/tickets?sort=priority" tone="bg-red-50 text-red-600" />
        <Stat icon={ShieldAlert} label="Open escalations" value={stats.openEscalations} to="/admin/escalations" tone="bg-purple-50 text-purple-600" />
        <Stat icon={Clock} label="Refunds awaiting review" value={stats.pendingRefunds} to="/admin/refunds?status=pending_review" tone="bg-amber-50 text-amber-600" />
        <Stat icon={ReceiptIndianRupee} label="Refunded (30 days)" value={formatINR(stats.refundedLast30DaysPaise)} to="/admin/refunds?status=completed" tone="bg-emerald-50 text-emerald-600" />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card title="Tickets by status" description={`${stats.total} total · ${stats.createdToday} created today`}>
          <div className="flex h-3 overflow-hidden rounded-full bg-slate-100" role="img" aria-label="Ticket status distribution">
            {STATUS_BARS.map(([key, , color]) => stats[key] > 0 && (
              <div key={key} className={color} style={{ width: `${(stats[key] / Math.max(stats.total, 1)) * 100}%` }} />
            ))}
          </div>
          <ul className="mt-4 space-y-2 text-sm">
            {STATUS_BARS.map(([key, label, color]) => (
              <li key={key} className="flex items-center justify-between">
                <span className="flex items-center gap-2 text-slate-600"><span className={`h-2.5 w-2.5 rounded-full ${color}`} /> {label}</span>
                <span className="font-medium text-slate-900">{stats[key]}</span>
              </li>
            ))}
          </ul>
          {stats.openByCategory.length > 0 && (
            <>
              <p className="mt-5 text-xs font-medium uppercase tracking-wide text-slate-500">Open by category</p>
              <ul className="mt-2 space-y-1.5 text-sm">
                {stats.openByCategory.map((c) => (
                  <li key={c.category} className="flex justify-between"><span className="text-slate-600">{humanize(c.category)}</span><span className="font-medium">{c.count}</span></li>
                ))}
              </ul>
            </>
          )}
        </Card>

        <Card title="Escalations needing review" actions={<Link to="/admin/escalations" className="text-sm font-medium text-brand-600">View queue</Link>} bodyClassName="">
          {escalations.items.length === 0 ? (
            <div className="p-5"><EmptyState icon={ShieldAlert} title="Queue is clear" description="No escalations waiting." /></div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {escalations.items.map((e) => (
                <li key={e.id}>
                  <Link to={`/admin/escalations/${e.id}`} className="block px-5 py-3 hover:bg-slate-50">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-slate-900">{e.ticketNumber} · {e.customerName}</span>
                      <StatusBadge kind="priority" status={e.priority} />
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {humanize(e.reason)}{e.refundAmountPaise ? ` · ${formatINR(e.refundAmountPaise)}` : ''} · {timeAgo(e.createdAt)}
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Assigned to me" actions={<Link to="/admin/tickets?assignedTo=me" className="text-sm font-medium text-brand-600">View all</Link>} bodyClassName="">
          {mine.items.length === 0 ? (
            <div className="p-5"><EmptyState icon={Inbox} title="Nothing assigned to you" description="Pick a ticket from the unassigned queue." /></div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {mine.items.map((t) => (
                <li key={t.id}>
                  <Link to={`/admin/tickets/${t.id}`} className="block px-5 py-3 hover:bg-slate-50">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium text-slate-900">{t.subject}</span>
                      <StatusBadge kind="ticket_staff" status={t.status} />
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">{t.ticketNumber} · {t.customerName} · {timeAgo(t.updatedAt)}</p>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
