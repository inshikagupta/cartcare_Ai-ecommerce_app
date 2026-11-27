/**
 * OPTIONAL demo data (npm run db:seed:demo) — not used by the normal setup.
 *
 * Dates are RELATIVE TO "NOW" (deliveredDaysAgo) so every scenario stays
 * valid no matter when you run the seed — e.g. ORD-10001 is always inside
 * its return window and ORD-10003 is always outside it.
 *
 * Prices are in RUPEES here for readability; the seeder converts to paise.
 * Emails use example.com (reserved for documentation — never real people).
 */

const users = [
  { key: 'priya', name: 'Priya Sharma', email: 'priya@example.com', role: 'customer' },
  { key: 'rahul', name: 'Rahul Verma', email: 'rahul@example.com', role: 'customer' },
  { key: 'ananya', name: 'Ananya Iyer', email: 'ananya@example.com', role: 'customer' },
  { key: 'agent', name: 'Arjun Mehta', email: 'agent@example.com', role: 'agent' },
  { key: 'admin', name: 'Neha Kapoor', email: 'admin@example.com', role: 'admin' },
];

/**
 * scenario = what the order is designed to demonstrate/test.
 * orderedDaysAgo defaults to deliveredDaysAgo + 4.
 */
const orders = [
  // ---------------- Priya: main demo customer ----------------
  {
    orderNumber: 'ORD-10001', customer: 'priya', status: 'delivered', deliveredDaysAgo: 5, city: 'Bengaluru',
    scenario: 'Eligible refund ≤ ₹5,000 (auto-processed)',
    items: [{ name: 'Cotton Kurta – Indigo', sku: 'APP-KUR-001', category: 'apparel', qty: 1, price: 1499 }],
  },
  {
    orderNumber: 'ORD-10002', customer: 'priya', status: 'delivered', deliveredDaysAgo: 3, city: 'Bengaluru',
    scenario: 'Eligible but > ₹5,000 → escalated to human',
    items: [{ name: 'Galaxy Nova 5G Smartphone (128 GB)', sku: 'ELE-PHN-205', category: 'electronics', qty: 1, price: 42999 }],
  },
  {
    orderNumber: 'ORD-10003', customer: 'priya', status: 'delivered', deliveredDaysAgo: 40, city: 'Bengaluru',
    scenario: 'Return window expired (electronics: 7 days)',
    items: [{ name: 'BoomBox Mini Bluetooth Speaker', sku: 'ELE-SPK-110', category: 'electronics', qty: 1, price: 3499 }],
  },
  {
    orderNumber: 'ORD-10004', customer: 'priya', status: 'shipped', orderedDaysAgo: 2, city: 'Bengaluru',
    scenario: 'Not delivered yet → refund not allowed',
    items: [{ name: 'Ceramic Dinner Set (18 pcs)', sku: 'HOM-DIN-018', category: 'home', qty: 1, price: 2799 }],
  },
  {
    orderNumber: 'ORD-10005', customer: 'priya', status: 'delivered', deliveredDaysAgo: 2, city: 'Bengaluru',
    scenario: 'Non-returnable category (groceries)',
    items: [{ name: 'Organic Dry Fruits Combo (1 kg)', sku: 'GRO-DRY-001', category: 'groceries', qty: 1, price: 1250 }],
  },
  {
    orderNumber: 'ORD-10006', customer: 'priya', status: 'delivered', deliveredDaysAgo: 10, city: 'Bengaluru',
    scenario: 'Mixed categories: jacket refundable (30d), smartwatch expired (7d) → max ₹2,999',
    items: [
      { name: 'Denim Jacket – Washed Blue', sku: 'APP-JKT-044', category: 'apparel', qty: 1, price: 2999 },
      { name: 'FitPulse Smartwatch', sku: 'ELE-WAT-312', category: 'electronics', qty: 1, price: 6999 },
    ],
  },

  // ---------------- Rahul ----------------
  {
    orderNumber: 'ORD-10007', customer: 'rahul', status: 'delivered', deliveredDaysAgo: 8, city: 'Pune',
    scenario: 'Partially refunded (₹499 book refunded) → ₹4,599 remaining',
    items: [
      { name: 'StrideMax Running Shoes', sku: 'APP-SHO-501', category: 'apparel', qty: 1, price: 4599 },
      { name: 'The Pragmatic Programmer (Paperback)', sku: 'BOK-PRG-020', category: 'books', qty: 1, price: 499 },
    ],
  },
  {
    orderNumber: 'ORD-10008', customer: 'rahul', status: 'cancelled', orderedDaysAgo: 15, city: 'Pune',
    scenario: 'Cancelled order → refund not allowed',
    items: [{ name: 'USB-C Fast Charger 65W', sku: 'ELE-CHG-065', category: 'electronics', qty: 1, price: 1999 }],
  },
  {
    orderNumber: 'ORD-10009', customer: 'rahul', status: 'delivered', deliveredDaysAgo: 1, city: 'Pune',
    scenario: "Belongs to Rahul — Priya must NOT be able to see it (access control)",
    items: [{ name: 'TabPro 11 Tablet', sku: 'ELE-TAB-011', category: 'electronics', qty: 1, price: 18500 }],
  },

  // ---------------- Ananya ----------------
  {
    orderNumber: 'ORD-10010', customer: 'ananya', status: 'delivered', deliveredDaysAgo: 12, city: 'Chennai',
    scenario: 'Already escalated: refund ₹6,499 pending human review (admin demo)',
    items: [{ name: 'AirCrisp Digital Air Fryer 4.5L', sku: 'HOM-AFR-045', category: 'home', qty: 1, price: 6499 }],
  },
  {
    orderNumber: 'ORD-10011', customer: 'ananya', status: 'placed', orderedDaysAgo: 1, city: 'Chennai',
    scenario: 'Just placed → open delivery-status ticket',
    items: [{ name: 'Vitamin C Face Serum 30ml', sku: 'BEA-SER-030', category: 'beauty', qty: 1, price: 899 }],
  },
  {
    orderNumber: 'ORD-10012', customer: 'ananya', status: 'delivered', deliveredDaysAgo: 20, city: 'Chennai',
    scenario: 'Return window expired (books: 10 days)',
    items: [{ name: 'Atomic Habits (Hardcover)', sku: 'BOK-ATH-001', category: 'books', qty: 1, price: 799 }],
  },
];

/**
 * Pre-existing support history so dashboards are not empty after seeding.
 * minutesAgo is relative to now; messages must be in chronological order.
 */
const tickets = [
  {
    key: 'rahul-book-refund',
    customer: 'rahul', orderNumber: 'ORD-10007', category: 'refund',
    subject: 'Refund for duplicate book in my order',
    description: 'I accidentally ordered a book I already own. Can I get a refund for it?',
    status: 'resolved', priority: 'low', createdMinutesAgo: 6 * 24 * 60,
    messages: [
      { sender: 'customer', minutesAgo: 6 * 24 * 60, content: 'Hi, I accidentally ordered The Pragmatic Programmer again in ORD-10007. Can I return it?' },
      { sender: 'tool', minutesAgo: 6 * 24 * 60 - 1, content: 'get_order_details(ORD-10007) → ok',
        metadata: { tool: 'get_order_details', args: { order_id: 'ORD-10007' }, ok: true } },
      { sender: 'tool', minutesAgo: 6 * 24 * 60 - 1, content: 'process_refund(ORD-10007, ₹499.00) → completed',
        metadata: { tool: 'process_refund', args: { order_id: 'ORD-10007', amount: 499 }, ok: true } },
      { sender: 'ai', minutesAgo: 6 * 24 * 60 - 1, content: 'Books can be returned within 10 days of delivery, and your order is eligible. I have processed a refund of ₹499.00 for the book. It will reflect in your original payment method within 5–7 business days.' },
      { sender: 'system', minutesAgo: 6 * 24 * 60 - 1, content: 'Refund of ₹499.00 completed.' },
      { sender: 'customer', minutesAgo: 6 * 24 * 60 - 3, content: 'Great, thank you!' },
    ],
    refund: { amount: 499, reason: 'Duplicate purchase of a book the customer already owns', status: 'completed', source: 'ai_agent' },
    resolvedMinutesAgo: 6 * 24 * 60 - 3,
  },
  {
    key: 'rahul-account',
    customer: 'rahul', orderNumber: null, category: 'account',
    subject: 'Unable to update my phone number',
    description: 'The profile page shows an error when I try to change my phone number.',
    status: 'in_progress', priority: 'medium', assignedTo: 'agent', createdMinutesAgo: 26 * 60,
    messages: [
      { sender: 'customer', minutesAgo: 26 * 60, content: 'Every time I save a new phone number I get "Something went wrong".' },
      { sender: 'agent', minutesAgo: 20 * 60, content: 'Thanks Rahul, I have reproduced the issue and raised it with our engineering team. I will update you shortly.' },
    ],
    notes: [{ author: 'agent', minutesAgo: 20 * 60, body: 'Reproduced on web. Looks like a validation bug for +91 numbers with spaces. Raised internally.' }],
  },
  {
    key: 'ananya-airfryer',
    customer: 'ananya', orderNumber: 'ORD-10010', category: 'refund',
    subject: 'Air fryer stopped heating',
    description: 'My air fryer stopped heating after a week of use. I would like a refund.',
    status: 'escalated', priority: 'high', createdMinutesAgo: 22 * 60,
    messages: [
      { sender: 'customer', minutesAgo: 22 * 60, content: 'My air fryer from ORD-10010 stopped heating. I want a full refund please.' },
      { sender: 'tool', minutesAgo: 22 * 60 - 1, content: 'get_order_details(ORD-10010) → ok',
        metadata: { tool: 'get_order_details', args: { order_id: 'ORD-10010' }, ok: true } },
      { sender: 'tool', minutesAgo: 22 * 60 - 1, content: 'search_return_policy(home) → 2 sections',
        metadata: { tool: 'search_return_policy', args: { category: 'home' }, ok: true } },
      { sender: 'tool', minutesAgo: 22 * 60 - 1, content: 'process_refund(ORD-10010, ₹6,499.00) → pending_review (above ₹5,000 limit)',
        metadata: { tool: 'process_refund', args: { order_id: 'ORD-10010', amount: 6499 }, ok: true } },
      { sender: 'ai', minutesAgo: 22 * 60 - 1, content: 'I am sorry about the faulty air fryer. Your order is within the 15-day return window for Home & Kitchen items. Because the refund amount (₹6,499.00) is above ₹5,000, it needs approval from a support specialist. I have submitted it for review — you will be notified once a decision is made.' },
      { sender: 'system', minutesAgo: 22 * 60 - 1, content: 'Ticket escalated to a human agent for refund approval.' },
    ],
    refund: { amount: 6499, reason: 'Product stopped heating after one week (defective)', status: 'pending_review', source: 'ai_agent' },
    escalation: {
      reason: 'refund_above_limit', priority: 'high', status: 'open',
      summary: 'Customer requests full refund of ₹6,499.00 for ORD-10010 (AirCrisp Air Fryer) — stopped heating after one week. Order delivered 12 days ago, within the 15-day Home & Kitchen window. Amount exceeds ₹5,000 auto-approval limit.',
    },
  },
  {
    key: 'ananya-delivery',
    customer: 'ananya', orderNumber: 'ORD-10011', category: 'delivery',
    subject: 'When will my face serum be shipped?',
    description: 'I placed the order yesterday. Can you tell me the expected delivery date?',
    status: 'open', priority: 'low', createdMinutesAgo: 3 * 60,
    messages: [
      { sender: 'customer', minutesAgo: 3 * 60, content: 'I placed the order yesterday. Can you tell me the expected delivery date?' },
    ],
  },
];

/** Demo catalog for the shop (prices in rupees). */
const products = [
  { sku: 'APP-KUR-001', name: 'Cotton Kurta – Indigo', category: 'apparel', price: 1499, stock: 40, description: 'Breathable cotton kurta, regular fit.' },
  { sku: 'APP-JKT-044', name: 'Denim Jacket – Washed Blue', category: 'apparel', price: 2999, stock: 25, description: 'Classic washed denim jacket.' },
  { sku: 'ELE-PHN-205', name: 'Galaxy Nova 5G Smartphone (128 GB)', category: 'electronics', price: 42999, stock: 10, description: '6.5" display, 5G, 128 GB storage.' },
  { sku: 'ELE-SPK-110', name: 'BoomBox Mini Bluetooth Speaker', category: 'electronics', price: 3499, stock: 30, description: 'Portable speaker with 12-hour battery.' },
  { sku: 'HOM-AFR-045', name: 'AirCrisp Digital Air Fryer 4.5L', category: 'home', price: 6499, stock: 15, description: 'Digital air fryer with 8 presets.' },
  { sku: 'HOM-DIN-018', name: 'Ceramic Dinner Set (18 pcs)', category: 'home', price: 2799, stock: 20, description: 'Microwave-safe ceramic dinner set.' },
  { sku: 'BOK-ATH-001', name: 'Atomic Habits (Hardcover)', category: 'books', price: 799, stock: 50, description: 'Bestselling book on building good habits.' },
  { sku: 'BEA-SER-030', name: 'Vitamin C Face Serum 30ml', category: 'beauty', price: 899, stock: 60, description: 'Brightening serum for daily use.' },
  { sku: 'GRO-DRY-001', name: 'Organic Dry Fruits Combo (1 kg)', category: 'groceries', price: 1250, stock: 35, description: 'Almonds, cashews and raisins.' },
];

module.exports = { users, orders, tickets, products };
