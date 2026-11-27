import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { Package, Search } from 'lucide-react';
import { useAsync, useDocumentTitle } from '../../hooks/useAsync';
import { useDebounced, useListParams } from '../../hooks/useListParams';
import { getOrder, getSettings, listOrders, updateOrderStatus } from '../../api/admin.api';
import { getErrorMessage } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { Alert, Button, Card, DetailList, EmptyState, ErrorState, Input, PageHeader, PageLoader, Pagination, Select } from '../../components/ui';
import { StatusBadge, statusLabel } from '../../components/StatusBadge';
import { OrderContextCard } from '../../components/admin/OrderContextCard';
import { formatDate, formatDateTime, formatINR } from '../../utils/format';

const STATUS = ['placed', 'shipped', 'delivered', 'cancelled', 'returned'].map((s) => ({ value: s, label: statusLabel('order', s) }));

export function AdminOrders() {
  useDocumentTitle('Orders');
  const { get, set, page } = useListParams();
  const [search, setSearch] = useState(get('q'));
  const q = useDebounced(search);
  useEffect(() => {
    if (q !== get('q')) set('q', q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const query = Object.fromEntries(Object.entries({ status: get('status'), q: get('q'), page, limit: 15 }).filter(([, v]) => v !== ''));
  const { status, data, error, reload } = useAsync(() => listOrders(query), [JSON.stringify(query)]);

  return (
    <>
      <PageHeader title="Orders" description="Look up any customer's order and its refund eligibility." />
      <Card bodyClassName="">
        <div className="grid grid-cols-1 gap-3 border-b border-slate-100 p-4 sm:grid-cols-3">
          <div className="relative sm:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <Input aria-label="Search orders" placeholder="Order no., customer name or email…" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
          </div>
          <Select aria-label="Status" value={get('status')} onChange={(e) => set('status', e.target.value)} options={STATUS} placeholder="All statuses" />
        </div>
        {status === 'loading' && <PageLoader />}
        {status === 'error' && <div className="p-5"><ErrorState message={error} onRetry={reload} /></div>}
        {status === 'success' && data.items.length === 0 && <div className="p-5"><EmptyState icon={Package} title="No orders found" /></div>}
        {status === 'success' && data.items.length > 0 && (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr><th className="px-4 py-3 font-medium">Order</th><th className="px-4 py-3 font-medium">Customer</th><th className="px-4 py-3 font-medium">Total</th><th className="px-4 py-3 font-medium">Status</th><th className="px-4 py-3 font-medium">Ordered</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.items.map((o) => (
                    <tr key={o.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3"><Link to={`/admin/orders/${o.orderNumber}`} className="font-medium text-brand-600">{o.orderNumber}</Link><span className="block max-w-[16rem] truncate text-xs text-slate-500">{o.firstItemName}{o.itemCount > 1 ? ` +${o.itemCount - 1}` : ''}</span></td>
                      <td className="px-4 py-3"><span className="block">{o.customerName}</span><span className="text-xs text-slate-500">{o.customerEmail}</span></td>
                      <td className="px-4 py-3">{formatINR(o.totalAmountPaise)}</td>
                      <td className="px-4 py-3"><StatusBadge kind="order" status={o.status} /></td>
                      <td className="px-4 py-3 text-xs text-slate-500">{formatDate(o.orderedAt)}</td>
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

const NEXT_ACTIONS = {
  placed: [['shipped', 'Mark shipped', 'primary'], ['cancelled', 'Cancel order', 'danger']],
  shipped: [['delivered', 'Mark delivered', 'success'], ['cancelled', 'Cancel order', 'danger']],
};

/** Staff move orders through fulfilment; admins may back-date a delivery (demo). */
function FulfilmentCard({ order, onUpdated }) {
  const { user } = useAuth();
  const settings = useAsync(() => getSettings(), []);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [backdate, setBackdate] = useState('');
  const canBackdate = user.role === 'admin' && settings.data?.orders?.backdatingEnabled && ['placed', 'shipped', 'delivered'].includes(order.status);

  const run = async (status, deliveredAt) => {
    if (status === 'cancelled' && !window.confirm(`Cancel ${order.orderNumber}? Stock will be restored.`)) return;
    setBusy(status);
    setError('');
    try {
      await updateOrderStatus(order.orderNumber, { status, deliveredAt });
      setBackdate('');
      onUpdated();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy('');
    }
  };

  const auto = settings.data?.orders;
  return (
    <Card title="Fulfilment">
      <div className="space-y-4 text-sm">
        {error && <Alert tone="error">{error}</Alert>}
        <DetailList
          items={[
            { label: 'Ordered', value: formatDateTime(order.orderedAt) },
            { label: 'Shipped', value: formatDateTime(order.shippedAt) },
            { label: order.status === 'cancelled' ? 'Cancelled' : 'Delivered', value: formatDateTime(order.status === 'cancelled' ? order.cancelledAt : order.deliveredAt) },
            { label: 'Payment', value: order.paymentReference ? <span className="font-mono text-xs">{order.paymentReference}</span> : 'Demo order' },
          ]}
        />
        {NEXT_ACTIONS[order.status] ? (
          <div className="flex flex-wrap gap-2">
            {NEXT_ACTIONS[order.status].map(([status, label, variant]) => (
              <Button key={status} size="sm" variant={variant} loading={busy === status} disabled={Boolean(busy)} onClick={() => run(status)}>{label}</Button>
            ))}
          </div>
        ) : (
          <p className="text-xs text-slate-500">No further fulfilment steps for a {order.status} order.</p>
        )}
        {auto?.autoFulfilment && order.paymentReference && ['placed', 'shipped'].includes(order.status) && (
          <p className="text-xs text-slate-500">Automatic fulfilment is on: ships after {auto.autoShipAfterSeconds}s, delivers {auto.autoDeliverAfterSeconds}s later.</p>
        )}
        {canBackdate && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
            <p className="text-xs font-medium text-amber-900">Demo tool (admin): back-date the delivery</p>
            <p className="mt-0.5 text-xs text-amber-800">Use to test the &ldquo;return window expired&rdquo; case. Logged in the audit log.</p>
            <div className="mt-2 flex flex-wrap items-end gap-2">
              <Input aria-label="Delivered on" type="date" value={backdate} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setBackdate(e.target.value)} className="w-44" />
              <Button size="sm" variant="secondary" disabled={!backdate || Boolean(busy)} loading={busy === 'delivered'} onClick={() => run('delivered', new Date(`${backdate}T12:00:00`).toISOString())}>Set delivered date</Button>
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}

export function AdminOrderDetail() {
  const { orderRef } = useParams();
  useDocumentTitle(orderRef);
  const { status, data: order, error, reload } = useAsync(() => getOrder(orderRef), [orderRef]);

  if (status === 'loading' && !order) return <PageLoader />;
  if (!order) return (<><PageHeader title={orderRef} backTo="/admin/orders" backLabel="Orders" /><ErrorState message={error} onRetry={reload} /></>);

  return (
    <>
      <PageHeader backTo="/admin/orders" backLabel="Orders" title={order.orderNumber} description={`${order.customerName} · ${order.customerEmail}`} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          <OrderContextCard order={order} title="Order & eligibility" />
          <FulfilmentCard order={order} onUpdated={() => reload({ silent: true })} />
        </div>
        <Card title="Refund history" bodyClassName="">
          {order.refunds.length === 0 ? <p className="p-5 text-sm text-slate-500">No refunds for this order.</p> : (
            <ul className="divide-y divide-slate-100">
              {order.refunds.map((r) => (
                <li key={r.id} className="px-5 py-3 text-sm">
                  <div className="flex items-center justify-between"><span className="font-medium">{formatINR(r.amountPaise)}</span><StatusBadge kind="refund" status={r.status} /></div>
                  <p className="text-xs text-slate-500">{formatDateTime(r.createdAt)} · {r.source === 'ai_agent' ? 'AI chat' : 'refund form'}{r.ticketId ? <> · <Link to={`/admin/tickets/${r.ticketId}`} className="text-brand-600">ticket</Link></> : null}</p>
                  {r.reviewNote && <p className="mt-1 text-xs text-slate-600">Note: {r.reviewNote}</p>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
