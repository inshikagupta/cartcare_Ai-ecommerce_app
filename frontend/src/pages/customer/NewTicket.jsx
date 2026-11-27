import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { createTicket } from '../../api/tickets.api';
import { listOrders } from '../../api/orders.api';
import { getErrorMessage, getFieldErrors } from '../../api/client';
import { useAsync, useDocumentTitle } from '../../hooks/useAsync';
import { Alert, Button, Card, Input, PageHeader, Select, Textarea } from '../../components/ui';
import { formatDate } from '../../utils/format';

const CATEGORIES = [
  { value: 'order_issue', label: 'Problem with an order' },
  { value: 'delivery', label: 'Delivery / tracking' },
  { value: 'refund', label: 'Return or refund' },
  { value: 'product', label: 'Product question' },
  { value: 'account', label: 'Account & login' },
  { value: 'general', label: 'Something else' },
];

function validate({ category, subject, description }) {
  const errors = {};
  if (!category) errors.category = 'Choose a category.';
  if (subject.trim().length < 3) errors.subject = 'Add a short subject (at least 3 characters).';
  else if (subject.trim().length > 200) errors.subject = 'Keep the subject under 200 characters.';
  if (description.trim().length < 10) errors.description = 'Describe the problem (at least 10 characters).';
  else if (description.trim().length > 5000) errors.description = 'Keep the description under 5000 characters.';
  return errors;
}

export default function NewTicket() {
  useDocumentTitle('New ticket');
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [form, setForm] = useState({ category: params.get('order') ? 'order_issue' : '', subject: '', description: '', orderRef: params.get('order') || '' });
  const [errors, setErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const orders = useAsync(() => listOrders({ limit: 50 }), []);

  const update = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    const next = validate(form);
    setErrors(next);
    if (Object.keys(next).length) return;

    setSubmitting(true);
    setSubmitError('');
    try {
      const ticket = await createTicket({
        category: form.category, subject: form.subject.trim(), description: form.description.trim(), orderRef: form.orderRef || undefined,
      });
      navigate(`/tickets/${ticket.id}`, { replace: true });
    } catch (err) {
      setErrors(getFieldErrors(err));
      setSubmitError(getErrorMessage(err, 'Could not create the ticket.'));
    } finally {
      setSubmitting(false);
    }
  };

  const orderOptions = (orders.data?.items || []).map((o) => ({ value: o.orderNumber, label: `${o.orderNumber} · ${o.firstItemName} · ${formatDate(o.orderedAt)}` }));

  return (
    <>
      <PageHeader backTo="/tickets" backLabel="Support tickets" title="Create a support ticket" description="Tell us what went wrong — a specialist will reply here. For instant answers, try the chat." />
      <Card className="max-w-2xl">
        <form onSubmit={submit} noValidate className="space-y-5">
          {submitError && <Alert tone="error">{submitError}</Alert>}
          <Select label="Category" value={form.category} onChange={update('category')} options={CATEGORIES} placeholder="Choose a category" error={errors.category} required />
          <Select
            label="Related order (optional)"
            value={form.orderRef}
            onChange={update('orderRef')}
            options={orderOptions}
            placeholder={orders.loading ? 'Loading your orders…' : orders.status === 'error' ? 'Could not load orders' : 'No specific order'}
            disabled={orders.loading}
            error={errors.orderRef}
          />
          <Input label="Subject" value={form.subject} onChange={update('subject')} maxLength={200} error={errors.subject} placeholder="e.g. Item arrived damaged" required />
          <Textarea label="Description" rows={6} value={form.description} onChange={update('description')} maxLength={5000} error={errors.description} hint={`${form.description.length}/5000`} placeholder="What happened? Include anything that helps us resolve it quickly." required />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => navigate(-1)} disabled={submitting}>Cancel</Button>
            <Button type="submit" loading={submitting}>Submit ticket</Button>
          </div>
        </form>
      </Card>
    </>
  );
}
