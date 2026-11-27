import { Badge } from './ui';

/**
 * One place that maps backend status values to customer-friendly labels and
 * colours, so the same status always looks the same everywhere.
 */
const STATUS = {
  order: {
    placed: ['Placed', 'gray'],
    shipped: ['Shipped', 'blue'],
    delivered: ['Delivered', 'green'],
    cancelled: ['Cancelled', 'red'],
    returned: ['Returned', 'amber'],
  },
  ticket: {
    open: ['Open', 'blue'],
    in_progress: ['In progress', 'indigo'],
    awaiting_customer: ['Awaiting your reply', 'amber'],
    escalated: ['With a specialist', 'purple'],
    resolved: ['Resolved', 'green'],
    closed: ['Closed', 'gray'],
  },
  // Same ticket statuses, worded for support staff.
  ticket_staff: {
    open: ['Open', 'blue'],
    in_progress: ['In progress', 'indigo'],
    awaiting_customer: ['Awaiting customer', 'amber'],
    escalated: ['Escalated', 'purple'],
    resolved: ['Resolved', 'green'],
    closed: ['Closed', 'gray'],
  },
  refund: {
    pending_review: ['Under review', 'amber'],
    approved: ['Approved · processing', 'blue'],
    completed: ['Refunded', 'green'],
    rejected: ['Not approved', 'red'],
    failed: ['Failed', 'red'],
    denied: ['Not eligible', 'red'],
  },
  priority: {
    low: ['Low', 'gray'],
    medium: ['Medium', 'blue'],
    high: ['High', 'amber'],
    urgent: ['Urgent', 'red'],
  },
  escalation: {
    open: ['Open', 'purple'],
    info_requested: ['Info requested', 'amber'],
    resolved: ['Resolved', 'green'],
  },
};

export function statusLabel(kind, status) {
  return STATUS[kind]?.[status]?.[0] || status;
}

export function StatusBadge({ kind, status, className }) {
  const [label, tone] = STATUS[kind]?.[status] || [status, 'gray'];
  return (
    <Badge tone={tone} className={className}>
      {label}
    </Badge>
  );
}
