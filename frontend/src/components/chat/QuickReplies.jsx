import { Package } from 'lucide-react';

/** Tappable chips under the conversation. Tapping sends the text as a message. */
export function QuickReplies({ label, options, onPick, disabled }) {
  if (!options?.length) return null;
  return (
    <div className="pl-10" data-testid="quick-replies">
      {label && <p className="mb-1.5 text-xs font-medium text-slate-500">{label}</p>}
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            disabled={disabled}
            onClick={() => onPick(o.value)}
            className="inline-flex items-center gap-1.5 rounded-full border border-brand-200 bg-white px-3 py-1.5 text-xs font-medium text-brand-700 shadow-sm transition hover:border-brand-400 hover:bg-brand-50 disabled:opacity-50"
          >
            {o.isOrder && <Package className="h-3.5 w-3.5" aria-hidden="true" />}
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

const ASKS_FOR_ORDER = /(order (number|id)|which order|ऑर्डर नंबर)/i;

/**
 * Picks quick replies from the latest assistant message (client-side only;
 * the server still validates everything the customer sends).
 *  - The assistant asked for an order number → the customer's recent orders.
 *  - Otherwise → a few follow-ups that fit what just happened.
 */
export function suggestReplies(messages, recentOrders = []) {
  const last = messages.at(-1);
  if (!last || last.senderType !== 'ai') return null;
  const meta = last.metadata || {};
  if (meta.actionId || meta.escalationId) return null; // the card / specialist takes over

  // Asked about an order without looking one up (examples like "ORD-10001" in
  // the question don't count — metadata says which orders were really checked).
  if (ASKS_FOR_ORDER.test(last.content) && !meta.orderNumbers?.length) {
    if (!recentOrders.length) return null;
    return {
      label: 'Pick an order',
      options: recentOrders.slice(0, 4).map((o) => ({ value: o.orderNumber, label: `${o.orderNumber} · ${o.firstItemName}`, isOrder: true })),
    };
  }

  const order = meta.orderNumbers?.[0];
  if (order) {
    return {
      options: [
        { value: `I want a refund for ${order}`, label: 'Request a refund' },
        { value: `What is the return policy for ${order}?`, label: 'Return policy' },
        { value: 'Thanks, that answers my question', label: 'That helps, thanks' },
      ],
    };
  }
  return {
    options: [
      { value: 'Where is my order?', label: 'Where is my order?' },
      { value: 'I want a refund', label: 'I want a refund' },
      { value: 'What is the return policy?', label: 'Return policy' },
    ],
  };
}
