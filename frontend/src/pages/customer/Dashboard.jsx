import { Link } from 'react-router';
import { ChevronRight, LifeBuoy, MessageCircle, Package, ReceiptIndianRupee, Sparkles } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useAsync, useDocumentTitle } from '../../hooks/useAsync';
import { listOrders } from '../../api/orders.api';
import { listTickets } from '../../api/tickets.api';
import { listRefunds } from '../../api/refunds.api';
import { Card, EmptyState, ErrorState, LinkButton, PageLoader } from '../../components/ui';
import { StatusBadge } from '../../components/StatusBadge';
import { formatDate, formatINR, timeAgo } from '../../utils/format';

const OPEN_TICKET_STATUSES = ['open', 'in_progress', 'awaiting_customer', 'escalated'];

function StatCard({ icon: Icon, label, value, to, tone }) {
  return (
    <Link to={to} className="group rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-brand-200 hover:shadow">
      <div className="flex items-center justify-between">
        <span className={`rounded-lg p-2 ${tone}`}><Icon className="h-5 w-5" /></span>
        <ChevronRight className="h-4 w-4 text-slate-300 group-hover:text-brand-500" />
      </div>
      <p className="mt-4 text-2xl font-bold text-slate-900">{value}</p>
      <p className="text-sm text-slate-500">{label}</p>
    </Link>
  );
}

function Row({ to, title, subtitle, right }) {
  return (
    <li>
      <Link to={to} className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-slate-50">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-slate-900">{title}</p>
          <p className="truncate text-xs text-slate-500">{subtitle}</p>
        </div>
        <div className="shrink-0">{right}</div>
      </Link>
    </li>
  );
}

export default function Dashboard() {
  useDocumentTitle('Dashboard');
  const { user } = useAuth();
  const { status, data, error, reload } = useAsync(async () => {
    const [orders, tickets, refunds] = await Promise.all([
      listOrders({ limit: 5 }),
      listTickets({ limit: 20 }),
      listRefunds({ limit: 5 }),
    ]);
    return { orders, tickets, refunds };
  }, []);

  if (status === 'loading') return <PageLoader />;
  if (status === 'error') return <ErrorState message={error} onRetry={reload} />;

  const openTickets = data.tickets.items.filter((t) => OPEN_TICKET_STATUSES.includes(t.status));
  const refundsInProgress = data.refunds.items.filter((r) => ['pending_review', 'approved'].includes(r.status));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Hi, {user.name.split(' ')[0]}</h1>
          <p className="mt-1 text-sm text-slate-500">Here's what's happening with your orders and support requests.</p>
        </div>
        <div className="flex gap-2">
          <LinkButton to="/tickets/new" variant="secondary"><LifeBuoy className="h-4 w-4" /> New ticket</LinkButton>
          <LinkButton to="/chat"><MessageCircle className="h-4 w-4" /> Chat with CartCare</LinkButton>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard icon={Package} label="Orders" value={data.orders.pagination.total} to="/orders" tone="bg-blue-50 text-blue-600" />
        <StatCard icon={LifeBuoy} label="Open support tickets" value={openTickets.length} to="/tickets" tone="bg-purple-50 text-purple-600" />
        <StatCard icon={ReceiptIndianRupee} label="Refunds in progress" value={refundsInProgress.length} to="/refunds" tone="bg-amber-50 text-amber-600" />
      </div>

      <div className="rounded-xl bg-gradient-to-r from-brand-600 to-emerald-500 p-5 text-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Sparkles className="mt-0.5 h-5 w-5 shrink-0" />
            <div>
              <p className="font-semibold">Need help fast? Ask CartCare.</p>
              <p className="text-sm text-brand-100">Check an order, understand our return policy or request a refund — 24/7.</p>
            </div>
          </div>
          <LinkButton to="/chat" variant="secondary" size="sm">Start a chat</LinkButton>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card title="Recent orders" actions={<Link to="/orders" className="text-sm font-medium text-brand-600">View all</Link>} bodyClassName="">
          {data.orders.items.length === 0 ? (
            <div className="p-5"><EmptyState icon={Package} title="No orders yet" action={<LinkButton to="/shop" size="sm">Browse the shop</LinkButton>} /></div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {data.orders.items.map((o) => (
                <Row key={o.id} to={`/orders/${o.orderNumber}`} title={o.orderNumber} subtitle={`${o.firstItemName}${o.itemCount > 1 ? ` +${o.itemCount - 1} more` : ''} · ${formatDate(o.orderedAt)}`} right={<StatusBadge kind="order" status={o.status} />} />
              ))}
            </ul>
          )}
        </Card>

        <Card title="Open tickets" actions={<Link to="/tickets" className="text-sm font-medium text-brand-600">View all</Link>} bodyClassName="">
          {openTickets.length === 0 ? (
            <div className="p-5"><EmptyState icon={LifeBuoy} title="No open tickets" description="Everything is sorted!" /></div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {openTickets.slice(0, 5).map((t) => (
                <Row key={t.id} to={`/tickets/${t.id}`} title={t.subject} subtitle={`${t.ticketNumber} · updated ${timeAgo(t.updatedAt)}`} right={<StatusBadge kind="ticket" status={t.status} />} />
              ))}
            </ul>
          )}
        </Card>

        <Card title="Refunds" actions={<Link to="/refunds" className="text-sm font-medium text-brand-600">View all</Link>} bodyClassName="">
          {data.refunds.items.length === 0 ? (
            <div className="p-5"><EmptyState icon={ReceiptIndianRupee} title="No refunds yet" /></div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {data.refunds.items.map((r) => (
                <Row key={r.id} to="/refunds" title={formatINR(r.amountPaise)} subtitle={`${r.orderNumber} · ${formatDate(r.createdAt)}`} right={<StatusBadge kind="refund" status={r.status} />} />
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
