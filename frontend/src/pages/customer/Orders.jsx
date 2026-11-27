import { Link, useSearchParams } from 'react-router';
import { ChevronRight, Package } from 'lucide-react';
import { useAsync, useDocumentTitle } from '../../hooks/useAsync';
import { listOrders } from '../../api/orders.api';
import { Card, EmptyState, ErrorState, LinkButton, PageHeader, PageLoader, Pagination, Select } from '../../components/ui';
import { StatusBadge } from '../../components/StatusBadge';
import { formatDate, formatINR } from '../../utils/format';

const STATUS_OPTIONS = ['placed', 'shipped', 'delivered', 'cancelled', 'returned'].map((s) => ({ value: s, label: s[0].toUpperCase() + s.slice(1) }));

export default function Orders() {
  useDocumentTitle('Orders');
  const [params, setParams] = useSearchParams();
  const page = Number(params.get('page')) || 1;
  const status = params.get('status') || '';

  const { status: loadStatus, data, error, reload } = useAsync(
    () => listOrders({ page, limit: 10, ...(status ? { status } : {}) }),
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
      <PageHeader title="Your orders" description="Track deliveries, see return deadlines and request refunds." />
      <Card
        bodyClassName=""
        actions={
          <div className="w-48">
            <Select aria-label="Filter by status" value={status} onChange={(e) => setFilter('status', e.target.value)} options={STATUS_OPTIONS} placeholder="All statuses" />
          </div>
        }
        title="Orders"
      >
        {loadStatus === 'loading' && <PageLoader />}
        {loadStatus === 'error' && <div className="p-5"><ErrorState message={error} onRetry={reload} /></div>}
        {loadStatus === 'success' && data.items.length === 0 && (
          <div className="p-5">
            <EmptyState
              icon={Package}
              title={status ? 'No orders with this status' : 'No orders yet'}
              description={status ? 'Try another filter.' : 'Place your first order from the shop — it will appear here.'}
              action={!status && <LinkButton to="/shop">Browse the shop</LinkButton>}
            />
          </div>
        )}
        {loadStatus === 'success' && data.items.length > 0 && (
          <>
            {/* Desktop table */}
            <table className="hidden w-full text-left text-sm md:table">
              <thead className="border-b border-slate-100 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-3 font-medium">Order</th>
                  <th className="px-5 py-3 font-medium">Items</th>
                  <th className="px-5 py-3 font-medium">Ordered</th>
                  <th className="px-5 py-3 font-medium">Total</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                  <th className="px-5 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.items.map((o) => (
                  <tr key={o.id} className="hover:bg-slate-50">
                    <td className="px-5 py-3 font-medium text-slate-900">
                      <Link to={`/orders/${o.orderNumber}`} className="hover:text-brand-600">{o.orderNumber}</Link>
                    </td>
                    <td className="max-w-xs truncate px-5 py-3 text-slate-600">
                      {o.firstItemName}{o.itemCount > 1 && <span className="text-slate-400"> +{o.itemCount - 1} more</span>}
                    </td>
                    <td className="px-5 py-3 text-slate-600">{formatDate(o.orderedAt)}</td>
                    <td className="px-5 py-3 text-slate-900">{formatINR(o.totalAmountPaise)}</td>
                    <td className="px-5 py-3"><StatusBadge kind="order" status={o.status} /></td>
                    <td className="px-5 py-3 text-right">
                      <Link to={`/orders/${o.orderNumber}`} className="text-sm font-medium text-brand-600 hover:text-brand-700">View</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Mobile cards */}
            <ul className="divide-y divide-slate-100 md:hidden">
              {data.items.map((o) => (
                <li key={o.id}>
                  <Link to={`/orders/${o.orderNumber}`} className="flex items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-slate-900">{o.orderNumber}</span>
                        <StatusBadge kind="order" status={o.status} />
                      </div>
                      <p className="mt-0.5 truncate text-sm text-slate-600">{o.firstItemName}</p>
                      <p className="text-xs text-slate-400">{formatDate(o.orderedAt)} · {formatINR(o.totalAmountPaise)}</p>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-slate-300" />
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
