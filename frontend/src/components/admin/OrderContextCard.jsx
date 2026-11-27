import { Link } from 'react-router';
import { CheckCircle2, XCircle } from 'lucide-react';
import { Card } from '../ui';
import { StatusBadge } from '../StatusBadge';
import { formatDate, formatINR } from '../../utils/format';
import { ProductImage } from '../ProductImage';

/** Order + backend-computed refund eligibility, for staff decisions. */
export function OrderContextCard({ order, title = 'Order' }) {
  if (!order) return null;
  const s = order.refundSummary;
  return (
    <Card
      title={title}
      actions={<Link to={`/admin/orders/${order.orderNumber}`} className="text-sm font-medium text-brand-600">{order.orderNumber}</Link>}
      bodyClassName=""
    >
      <div className="space-y-1 px-5 pt-4 text-sm text-slate-600">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge kind="order" status={order.status} />
          <span>Ordered {formatDate(order.orderedAt)}</span>
          {order.deliveredAt && <span>· Delivered {formatDate(order.deliveredAt)}</span>}
        </div>
        {order.customerName && <p className="text-xs text-slate-500">{order.customerName} · {order.customerEmail}</p>}
      </div>

      <ul className="mt-3 divide-y divide-slate-100 border-y border-slate-100">
        {order.items.map((i) => (
          <li key={i.id} className="flex items-start justify-between gap-3 px-5 py-2.5 text-sm">
            <ProductImage src={i.imageUrl} alt={i.productName} category={i.category} size="xs" />
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium text-slate-800">{i.productName}</p>
              <p className="text-xs text-slate-500">
                {i.categoryName} ·{' '}
                {!i.returnPolicy.isReturnable
                  ? 'non-returnable'
                  : i.returnDeadline
                    ? `${i.isWithinReturnWindow ? 'returnable until' : 'window ended'} ${formatDate(i.returnDeadline)}`
                    : `${i.returnPolicy.returnWindowDays}-day window`}
              </p>
            </div>
            <span className="shrink-0 text-slate-800">{formatINR(i.lineTotalPaise)}</span>
          </li>
        ))}
      </ul>

      <div className="space-y-1.5 px-5 py-4 text-sm">
        <div className="flex justify-between"><span className="text-slate-500">Order total</span><span className="font-medium">{formatINR(order.totalAmountPaise)}</span></div>
        <div className="flex justify-between"><span className="text-slate-500">Already refunded</span><span>{formatINR(s.refundedPaise)}</span></div>
        <div className="flex justify-between"><span className="text-slate-500">Pending refunds</span><span>{formatINR(s.pendingRefundPaise)}</span></div>
        <div className={`mt-2 flex items-start gap-2 rounded-lg p-2.5 text-xs ${s.eligible ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-700'}`}>
          {s.eligible ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <XCircle className="h-4 w-4 shrink-0" />}
          <span>{s.eligible ? `Eligible now — refundable balance ${formatINR(s.refundablePaise)}` : s.reason}</span>
        </div>
      </div>
    </Card>
  );
}
