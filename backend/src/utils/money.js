/**
 * All money is stored and computed as INTEGER PAISE (₹1 = 100 paise) to avoid
 * floating-point rounding errors. Convert only at the edges (input/output).
 */

const REFUND_AUTO_APPROVAL_LIMIT_PAISE = 500000; // ₹5,000.00

function rupeesToPaise(rupees) {
  const value = Number(rupees);
  if (!Number.isFinite(value)) throw new TypeError(`Invalid rupee amount: ${rupees}`);
  return Math.round(value * 100);
}

function paiseToRupees(paise) {
  return Number(paise) / 100;
}

const inrFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
});

/** 149900 → "₹1,499.00" */
function formatINR(paise) {
  return inrFormatter.format(paiseToRupees(paise));
}

module.exports = { REFUND_AUTO_APPROVAL_LIMIT_PAISE, rupeesToPaise, paiseToRupees, formatINR };
