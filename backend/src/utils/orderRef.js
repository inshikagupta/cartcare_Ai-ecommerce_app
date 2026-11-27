const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ORDER_NUMBER_RE = /^ORD-(\d{4,10})$/i;
const BARE_NUMBER_RE = /^\d{4,10}$/;

/**
 * Customers (and the AI) refer to orders as "ORD-10001", "ord-10001" or just
 * "10001"; internal links use the UUID. Normalizes all of these.
 *
 * @returns {{ type: 'id', value: string } | { type: 'number', value: string } | null}
 */
function parseOrderRef(input) {
  if (typeof input !== 'string') return null;
  const ref = input.trim();
  if (UUID_RE.test(ref)) return { type: 'id', value: ref.toLowerCase() };

  const match = ref.match(ORDER_NUMBER_RE);
  if (match) return { type: 'number', value: `ORD-${match[1]}` };
  if (BARE_NUMBER_RE.test(ref)) return { type: 'number', value: `ORD-${ref}` };
  return null;
}

module.exports = { parseOrderRef };
