import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Clock } from 'lucide-react';
import { Alert, Button, Input, Modal, Textarea } from './ui';
import { requestRefund } from '../api/refunds.api';
import { getErrorCode, getErrorMessage, getFieldErrors } from '../api/client';
import { formatINR, newIdempotencyKey, paiseToRupees, rupeesToPaise } from '../utils/format';

/**
 * Refund request form for one order.
 * - Client-side checks are for convenience only; the backend re-checks
 *   everything (ownership, window, balance, limit).
 * - ONE Idempotency-Key per opening of the modal: double clicks and retries
 *   after a network error resend the same key → never a duplicate refund.
 */
export function RefundRequestModal({ open, onClose, order, onCompleted }) {
  const maxPaise = order?.refundSummary?.refundablePaise ?? 0;
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);
  const keyRef = useRef(null);

  // Reset ONLY when the modal opens (not when the parent reloads the order
  // after success — that would wipe the result screen).
  useEffect(() => {
    if (open) {
      keyRef.current = newIdempotencyKey();
      setAmount(String(paiseToRupees(maxPaise)));
      setReason('');
      setErrors({});
      setSubmitError('');
      setResult(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const validate = () => {
    const next = {};
    const paise = rupeesToPaise(amount);
    if (!amount || Number.isNaN(paise) || paise <= 0) next.amount = 'Enter an amount greater than ₹0.';
    else if (paise > maxPaise) next.amount = `The most you can request is ${formatINR(maxPaise)}.`;
    if (reason.trim().length < 5) next.reason = 'Please tell us why (at least 5 characters).';
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const submit = async (e) => {
    e.preventDefault();
    if (submitting || !validate()) return;
    setSubmitting(true);
    setSubmitError('');
    try {
      const { refund } = await requestRefund(
        { orderRef: order.orderNumber, amountPaise: rupeesToPaise(amount), reason: reason.trim() },
        keyRef.current
      );
      setResult(refund);
      onCompleted?.(refund);
    } catch (err) {
      // The payment failed AFTER the refund was recorded (as 'failed'); the
      // server asks for a new attempt, which needs a NEW key. For every other
      // error nothing was created, so the same key stays safe to retry.
      if (getErrorCode(err) === 'REFUND_PROCESSING_FAILED') keyRef.current = newIdempotencyKey();
      const fields = getFieldErrors(err);
      setErrors({ amount: fields.amountPaise, reason: fields.reason });
      setSubmitError(getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const footer = result ? (
    <Button onClick={onClose}>Done</Button>
  ) : (
    <>
      <Button variant="secondary" onClick={onClose} disabled={submitting}>Cancel</Button>
      <Button type="submit" form="refund-form" loading={submitting}>Request refund</Button>
    </>
  );

  return (
    <Modal open={open} onClose={submitting ? () => {} : onClose} title={`Request a refund · ${order?.orderNumber || ''}`} footer={footer}>
      {result ? (
        <RefundResult refund={result} />
      ) : (
        <form id="refund-form" onSubmit={submit} noValidate className="space-y-4">
          <Alert tone="info">
            You can request up to <strong>{formatINR(maxPaise)}</strong> for this order. Refunds above ₹5,000 are reviewed by a support specialist.
          </Alert>
          {submitError && <Alert tone="error">{submitError}</Alert>}
          <Input
            label="Amount (₹)"
            type="number"
            inputMode="decimal"
            min="1"
            step="0.01"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            error={errors.amount}
            required
          />
          <Textarea
            label="Reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            error={errors.reason}
            placeholder="e.g. The size is too small"
            maxLength={1000}
            required
          />
        </form>
      )}
    </Modal>
  );
}

function RefundResult({ refund }) {
  if (refund.status === 'completed') {
    return (
      <div className="flex flex-col items-center py-4 text-center">
        <CheckCircle2 className="mb-3 h-12 w-12 text-emerald-500" />
        <h3 className="text-lg font-semibold text-slate-900">Refund processed</h3>
        <p className="mt-1 text-sm text-slate-600">
          {formatINR(refund.amountPaise)} will be credited to your original payment method.
        </p>
        <p className="mt-3 rounded-lg bg-slate-100 px-3 py-1.5 font-mono text-xs text-slate-700">Reference: {refund.gatewayReference}</p>
      </div>
    );
  }
  if (refund.status !== 'pending_review') {
    return <Alert tone="warning" title={`Refund status: ${refund.status}`}>Check the Refunds page for details.</Alert>;
  }
  return (
    <div className="flex flex-col items-center py-4 text-center">
      <Clock className="mb-3 h-12 w-12 text-amber-500" />
      <h3 className="text-lg font-semibold text-slate-900">Sent for review</h3>
      <p className="mt-1 max-w-sm text-sm text-slate-600">
        Your request for {formatINR(refund.amountPaise)} is above the automatic approval limit, so a support specialist will review it.
        You'll get a notification when it's decided.
      </p>
    </div>
  );
}
