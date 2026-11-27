import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { CheckCircle2, LifeBuoy, MessageCircle, ReceiptIndianRupee, XCircle } from 'lucide-react';
import { useAsync, useDocumentTitle } from '../../hooks/useAsync';
import { getOrder } from '../../api/orders.api';
import { Alert, Badge, Button, Card, DetailList, EmptyState, ErrorState, LinkButton, PageHeader, PageLoader } from '../../components/ui';
import { StatusBadge } from '../../components/StatusBadge';
import { RefundRequestModal } from '../../components/RefundRequestModal';
import { ProductImage } from '../../components/ProductImage';
import { formatDate, formatDateTime, formatINR } from '../../utils/format';

function ReturnWindow({ item }) {
  if (!item.returnPolicy.isReturnable) return <Badge tone="gray">Non-returnable</Badge>;
  if (!item.returnDeadline) return <span className="text-xs text-slate-500">{item.returnPolicy.returnWindowDays}-day window after delivery</span>;
  return item.isWithinReturnWindow ? (
    <span className="text-xs text-emerald-700">Returnable until {formatDate(item.returnDeadline)}</span>
  ) : (
    <span className="text-xs text-slate-500">Return window ended {formatDate(item.returnDeadline)}</span>
  );
}

/** placed → shipped → delivered (or cancelled) with dates. */
function Timeline({ order }) {
  const steps = order.status === 'cancelled'
    ? [['Placed', order.orderedAt], ['Cancelled', order.cancelledAt]]
    : [['Placed', order.orderedAt], ['Shipped', order.shippedAt], ['Delivered', order.deliveredAt]];
  return (
    <ol className="space-y-3">
      {steps.map(([label, date], index) => {
        const done = Boolean(date) || index === 0;
        return (
          <li key={label} className="flex items-start gap-3">
            <span className={`mt-1 h-3 w-3 shrink-0 rounded-full ${done ? (label === 'Cancelled' ? 'bg-red-500' : 'bg-emerald-500') : 'border-2 border-slate-300 bg-white'}`} />
            <div>
              <p className={`text-sm font-medium ${done ? 'text-slate-900' : 'text-slate-400'}`}>{label}</p>
              <p className="text-xs text-slate-500">{date ? formatDateTime(date) : 'Pending'}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export default function OrderDetail() {
  const { orderRef } = useParams();
  const location = useLocation();
  useDocumentTitle(orderRef);
  const [refundOpen, setRefundOpen] = useState(false);
  const { status, data: order, error, reload } = useAsync(() => getOrder(orderRef), [orderRef]);

  // While the order is on its way, refresh every 20 s to show shipping/delivery.
  useEffect(() => {
    if (!order || !['placed', 'shipped'].includes(order.status)) return undefined;
    const t = setInterval(() => document.visibilityState === 'visible' && reload({ silent: true }), 20000);
    return () => clearInterval(t);
  }, [order, reload]);

  if (status === 'loading' && !order) return <PageLoader />;
  if (status === 'error' && !order) {
    return (
      <>
        <PageHeader title="Order" backTo="/orders" backLabel="All orders" />
        <ErrorState title="We couldn't load this order" message={error} onRetry={reload} />
      </>
    );
  }

  const summary = order.refundSummary;

  return (
    <>
      <PageHeader
        backTo="/orders"
        backLabel="All orders"
        title={order.orderNumber}
        description={<span className="flex flex-wrap items-center gap-2"><StatusBadge kind="order" status={order.status} /> Ordered {formatDate(order.orderedAt)}</span>}
        actions={
          <>
            <LinkButton variant="secondary" to={`/tickets/new?order=${order.orderNumber}`}><LifeBuoy className="h-4 w-4" /> Get help</LinkButton>
            <LinkButton to={`/chat?order=${order.orderNumber}`}><MessageCircle className="h-4 w-4" /> Ask CartCare</LinkButton>
          </>
        }
      />

      {location.state?.justPlaced && (
        <Alert tone="success" className="mb-6" title="Order placed!">
          You'll be notified as it ships and is delivered. Once delivered you can request a return or get help from CartCare.
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title="Items" bodyClassName="">
            <ul className="divide-y divide-slate-100">
              {order.items.map((item) => (
                <li key={item.id} className="flex flex-wrap items-start justify-between gap-3 px-5 py-4">
                  <div className="flex min-w-0 items-start gap-3">
                    <ProductImage src={item.imageUrl} alt={item.productName} category={item.category} size="sm" />
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900">{item.productName}</p>
                      <p className="text-xs text-slate-500">{item.categoryName} · Qty {item.quantity} · {formatINR(item.unitPricePaise)} each</p>
                      <div className="mt-1"><ReturnWindow item={item} /></div>
                    </div>
                  </div>
                  <p className="font-medium text-slate-900">{formatINR(item.lineTotalPaise)}</p>
                </li>
              ))}
            </ul>
            <div className="flex justify-between border-t border-slate-100 px-5 py-3 text-sm">
              <span className="font-medium text-slate-600">Total</span>
              <span className="font-semibold text-slate-900">{formatINR(order.totalAmountPaise)}</span>
            </div>
          </Card>

          <Card title="Refund history" bodyClassName="">
            {order.refunds.length === 0 ? (
              <div className="p-5"><EmptyState icon={ReceiptIndianRupee} title="No refunds for this order" /></div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {order.refunds.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                    <div>
                      <p className="text-sm font-medium text-slate-900">{formatINR(r.amountPaise)}</p>
                      <p className="text-xs text-slate-500">Requested {formatDateTime(r.createdAt)}</p>
                      {r.decisionNote && <p className="mt-1 text-xs text-red-700">Reason: {r.decisionNote}</p>}
                      {r.gatewayReference && <p className="mt-1 font-mono text-xs text-slate-500">Ref {r.gatewayReference}</p>}
                    </div>
                    <StatusBadge kind="refund" status={r.status} />
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <Card title="Delivery">
            <Timeline order={order} />
            <div className="mt-4 border-t border-slate-100 pt-4">
              <DetailList
                items={[
                  { label: 'Ship to', value: order.shippingCity || '—' },
                  { label: 'Payment', value: order.paymentReference ? <span className="font-mono text-xs">{order.paymentReference} (simulated)</span> : '—' },
                ]}
              />
            </div>
          </Card>

          <Card title="Refund eligibility">
            {summary.eligible ? (
              <div className="space-y-4">
                <div className="flex items-start gap-2 text-sm text-emerald-800">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>You can request a refund of up to <strong>{formatINR(summary.refundablePaise)}</strong>.</span>
                </div>
                {summary.refundedPaise > 0 && <p className="text-xs text-slate-500">Already refunded: {formatINR(summary.refundedPaise)}</p>}
                <Button className="w-full" onClick={() => setRefundOpen(true)}>Request refund</Button>
                <p className="text-xs text-slate-500">Refunds above ₹5,000 are reviewed by a support specialist.</p>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-start gap-2 text-sm text-slate-700">
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                  <span>{summary.reason}</span>
                </div>
                {summary.pendingRefundPaise > 0 && <Alert tone="info">A refund of {formatINR(summary.pendingRefundPaise)} is being processed.</Alert>}
                <p className="text-xs text-slate-500">Think this is wrong? <Link to={`/tickets/new?order=${order.orderNumber}`} className="font-medium text-brand-600">Contact support</Link>.</p>
              </div>
            )}
          </Card>
        </div>
      </div>

      <RefundRequestModal open={refundOpen} onClose={() => setRefundOpen(false)} order={order} onCompleted={() => reload({ silent: true })} />
    </>
  );
}
