import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { CheckCircle2, ChevronRight, Clock, ReceiptIndianRupee, ShieldCheck, XCircle } from 'lucide-react';
import { getOrder } from '../../api/orders.api';
import { Button } from '../ui';
import { StatusBadge } from '../StatusBadge';
import { ProductImage } from '../ProductImage';
import { formatDate, formatINR } from '../../utils/format';

// One request per order per page load, shared by every card that shows it
// (the conversation re-renders on every poll). Failed lookups are retried.
const orderCache = new Map();
function loadOrder(orderNumber) {
  if (!orderCache.has(orderNumber)) {
    const promise = getOrder(orderNumber).catch((err) => {
      orderCache.delete(orderNumber);
      throw err;
    });
    orderCache.set(orderNumber, promise);
  }
  return orderCache.get(orderNumber);
}

/** Compact order summary under an assistant reply that looked the order up. */
export function OrderCard({ orderNumber }) {
  const [order, setOrder] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    loadOrder(orderNumber).then((o) => alive && setOrder(o)).catch(() => alive && setFailed(true));
    return () => { alive = false; };
  }, [orderNumber]);

  if (failed) return null; // the text reply already has the facts
  const first = order?.items?.[0];
  const more = order ? order.items.length - 1 : 0;

  return (
    <Link
      to={`/orders/${orderNumber}`}
      className="mt-2 flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-2.5 transition hover:border-brand-300 hover:bg-brand-50/40"
      aria-label={`Open order ${orderNumber}`}
    >
      {order ? (
        <ProductImage src={first?.imageUrl} alt={first?.productName || orderNumber} category={first?.category} size="xs" />
      ) : (
        <div className="h-10 w-10 shrink-0 animate-pulse rounded-md bg-slate-200" />
      )}
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 text-xs font-semibold text-slate-900">
          {orderNumber} {order && <StatusBadge kind="order" status={order.status} />}
        </p>
        <p className="truncate text-xs text-slate-500">
          {order ? <>{first?.productName}{more > 0 && ` + ${more} more`} · {formatINR(order.totalAmountPaise)}</> : 'Loading order…'}
        </p>
        {order?.deliveredAt && <p className="text-[11px] text-slate-400">Delivered {formatDate(order.deliveredAt)}</p>}
      </div>
      <ChevronRight className="h-4 w-4 shrink-0 text-slate-300" aria-hidden="true" />
    </Link>
  );
}

/**
 * Refund proposal from the assistant. Nothing is refunded until the customer
 * presses Confirm — the server then re-checks every refund rule.
 */
export function RefundActionCard({ action, onConfirm, onCancel, busy }) {
  const expired = action.status === 'pending' && new Date(action.expiresAt) < new Date();
  const status = expired ? 'expired' : action.status;
  const refundStatus = action.result?.refundStatus;

  return (
    <div className="mt-2 rounded-xl border border-brand-200 bg-brand-50/60 p-3" data-testid="refund-action-card">
      <div className="flex items-start gap-2.5">
        <span className="rounded-lg bg-white p-1.5 text-brand-600 shadow-sm"><ReceiptIndianRupee className="h-4 w-4" aria-hidden="true" /></span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-slate-900">Refund {formatINR(action.amountPaise)}</p>
          <p className="text-xs text-slate-600">
            Order {action.orderNumber}
            {action.needsHumanApproval && ' · a specialist will review it after you confirm'}
          </p>
        </div>
      </div>

      {status === 'pending' && (
        <>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" onClick={() => onConfirm(action)} loading={busy === 'confirm'} disabled={Boolean(busy)}>
              <CheckCircle2 className="h-4 w-4" /> Confirm refund
            </Button>
            <Button size="sm" variant="secondary" onClick={() => onCancel(action)} loading={busy === 'cancel'} disabled={Boolean(busy)}>
              Cancel
            </Button>
          </div>
          <p className="mt-2 flex items-center gap-1 text-[11px] text-slate-500">
            <ShieldCheck className="h-3 w-3" aria-hidden="true" /> Our system re-checks the refund policy when you confirm.
          </p>
        </>
      )}
      {status === 'confirmed' && refundStatus && (
        <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-700">
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" /> Submitted <StatusBadge kind="refund" status={refundStatus} />
        </p>
      )}
      {status === 'confirmed' && !refundStatus && (
        <p className="mt-2 flex items-center gap-1.5 text-xs text-red-700">
          <XCircle className="h-3.5 w-3.5" aria-hidden="true" /> Not submitted{action.result?.error?.message ? `: ${action.result.error.message}` : ''}
        </p>
      )}
      {status === 'cancelled' && <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-500"><XCircle className="h-3.5 w-3.5" aria-hidden="true" /> Cancelled — nothing was changed.</p>}
      {status === 'expired' && <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-500"><Clock className="h-3.5 w-3.5" aria-hidden="true" /> This offer expired. Ask CartCare again if you still want a refund.</p>}
    </div>
  );
}
