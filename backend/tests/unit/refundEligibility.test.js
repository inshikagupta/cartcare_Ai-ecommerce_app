const { evaluateRefundEligibility } = require('../../src/services/refundEligibility');

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-06-15T12:00:00Z');
const daysBefore = (days) => new Date(NOW.getTime() - days * DAY_MS);

const policies = new Map([
  ['electronics', { displayName: 'Electronics', isReturnable: true, returnWindowDays: 7 }],
  ['apparel', { displayName: 'Apparel', isReturnable: true, returnWindowDays: 30 }],
  ['books', { displayName: 'Books', isReturnable: true, returnWindowDays: 10 }],
  ['groceries', { displayName: 'Groceries', isReturnable: false, returnWindowDays: 0 }],
]);

const item = (category, lineTotalPaise) => ({ category, lineTotalPaise });

function evaluate({ status = 'delivered', deliveredDaysAgo = 3, items, refunds = [], deliveredAt }) {
  const total = items.reduce((s, i) => s + i.lineTotalPaise, 0);
  return evaluateRefundEligibility({
    order: { status, totalAmountPaise: total, deliveredAt: deliveredAt ?? (status === 'delivered' ? daysBefore(deliveredDaysAgo) : null) },
    items,
    policies,
    refunds,
    now: NOW,
  });
}

describe('evaluateRefundEligibility', () => {
  it('eligible: delivered inside the window → full amount refundable', () => {
    const r = evaluate({ deliveredDaysAgo: 5, items: [item('apparel', 149900)] });
    expect(r).toMatchObject({ eligible: true, refundablePaise: 149900, reasonCode: null });
    expect(r.items[0].isWithinReturnWindow).toBe(true);
    expect(r.items[0].returnDeadline).toEqual(new Date(daysBefore(5).getTime() + 30 * DAY_MS));
  });

  it('boundary: exactly at the deadline is still eligible, 1 ms later is not', () => {
    const atDeadline = evaluate({ deliveredAt: daysBefore(7), items: [item('electronics', 100000)] });
    expect(atDeadline.eligible).toBe(true);

    const justAfter = evaluate({ deliveredAt: new Date(daysBefore(7).getTime() - 1), items: [item('electronics', 100000)] });
    expect(justAfter).toMatchObject({ eligible: false, reasonCode: 'RETURN_WINDOW_EXPIRED', refundablePaise: 0 });
  });

  it('expired: outside the category window', () => {
    const r = evaluate({ deliveredDaysAgo: 40, items: [item('electronics', 349900)] });
    expect(r).toMatchObject({ eligible: false, reasonCode: 'RETURN_WINDOW_EXPIRED' });
    expect(r.reason).toMatch(/return window/i);
  });

  it.each([
    ['placed', 'ORDER_NOT_DELIVERED'],
    ['shipped', 'ORDER_NOT_DELIVERED'],
    ['cancelled', 'ORDER_CANCELLED'],
    ['returned', 'ORDER_RETURNED'],
  ])('order status %s → %s', (status, reasonCode) => {
    const r = evaluate({ status, items: [item('apparel', 100000)] });
    expect(r).toMatchObject({ eligible: false, reasonCode, refundablePaise: 0 });
  });

  it('non-returnable category', () => {
    const r = evaluate({ deliveredDaysAgo: 1, items: [item('groceries', 125000)] });
    expect(r).toMatchObject({ eligible: false, reasonCode: 'NOT_RETURNABLE' });
    expect(r.items[0].returnDeadline).toBeNull();
  });

  it('mixed order: only items still inside their window count', () => {
    const r = evaluate({ deliveredDaysAgo: 10, items: [item('apparel', 299900), item('electronics', 699900)] });
    expect(r).toMatchObject({ eligible: true, refundablePaise: 299900, eligibleItemsTotalPaise: 299900 });
    expect(r.items.map((i) => i.isWithinReturnWindow)).toEqual([true, false]);
  });

  it('subtracts completed refunds from the refundable balance', () => {
    const r = evaluate({
      deliveredDaysAgo: 8,
      items: [item('apparel', 459900), item('books', 49900)],
      refunds: [{ status: 'completed', amountPaise: 49900 }],
    });
    expect(r).toMatchObject({ eligible: true, refundablePaise: 459900, refundedPaise: 49900 });
  });

  it('does not double-count a past refund once the refunded item expires', () => {
    // Book (10d) refunded earlier; now day 12 → book expired, shoes (30d) still eligible.
    const r = evaluate({
      deliveredDaysAgo: 12,
      items: [item('apparel', 459900), item('books', 49900)],
      refunds: [{ status: 'completed', amountPaise: 49900 }],
    });
    expect(r.refundablePaise).toBe(459900); // not 459900 - 49900
  });

  it('rejected and failed refunds do not reduce the balance', () => {
    const r = evaluate({
      items: [item('apparel', 100000)],
      refunds: [{ status: 'rejected', amountPaise: 100000 }, { status: 'failed', amountPaise: 100000 }],
    });
    expect(r).toMatchObject({ eligible: true, refundablePaise: 100000 });
  });

  it.each(['pending_review', 'approved'])('an open (%s) refund blocks a new one', (status) => {
    const r = evaluate({ items: [item('apparel', 100000)], refunds: [{ status, amountPaise: 1000 }] });
    expect(r).toMatchObject({ eligible: false, reasonCode: 'REFUND_ALREADY_IN_PROGRESS', pendingRefundPaise: 1000, hasOpenRefund: true });
  });

  it('fully refunded order', () => {
    const r = evaluate({ items: [item('apparel', 100000)], refunds: [{ status: 'completed', amountPaise: 100000 }] });
    expect(r).toMatchObject({ eligible: false, reasonCode: 'FULLY_REFUNDED' });
  });

  it('throws if a category has no policy (misconfiguration must not silently allow refunds)', () => {
    expect(() => evaluate({ items: [item('vehicles', 100)] })).toThrow(/No refund policy/);
  });
});
