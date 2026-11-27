import { useEffect, useState } from 'react';
import { Alert, Button, Modal, Textarea } from '../ui';
import { getErrorMessage } from '../../api/client';

/**
 * Confirmation dialog for staff decisions (approve / reject / request info).
 * `noteRequired` notes are shown to the customer, so they need real text.
 */
export function DecisionModal({ open, onClose, title, description, confirmLabel, variant = 'primary', noteLabel, notePlaceholder, noteHint, noteRequired = false, onConfirm }) {
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [noteError, setNoteError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setNote('');
      setError('');
      setNoteError('');
    }
  }, [open]);

  const submit = async (e) => {
    e.preventDefault();
    if (noteRequired && note.trim().length < 5) {
      setNoteError('Please write at least 5 characters.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      await onConfirm(note.trim());
      onClose();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={submitting ? () => {} : onClose}
      title={title}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>Cancel</Button>
          <Button type="submit" form="decision-form" variant={variant} loading={submitting}>{confirmLabel}</Button>
        </>
      }
    >
      <form id="decision-form" onSubmit={submit} noValidate className="space-y-4">
        {description && <div className="text-sm text-slate-600">{description}</div>}
        {error && <Alert tone="error">{error}</Alert>}
        <Textarea
          label={noteLabel}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={notePlaceholder}
          hint={noteHint}
          error={noteError}
          required={noteRequired}
          maxLength={2000}
          rows={4}
        />
      </form>
    </Modal>
  );
}

/** Ready-made configs for the three decisions. */
export const DECISIONS = {
  approve: {
    title: 'Approve refund',
    confirmLabel: 'Approve & pay',
    variant: 'success',
    noteLabel: 'Internal note (optional)',
    notePlaceholder: 'e.g. Verified defect from customer photos',
    noteHint: 'Visible to staff only. The backend re-checks eligibility before paying.',
  },
  reject: {
    title: 'Reject refund',
    confirmLabel: 'Reject',
    variant: 'danger',
    noteLabel: 'Reason for the customer',
    notePlaceholder: 'Explain why the refund was not approved',
    noteHint: 'This message is shown to the customer.',
    noteRequired: true,
  },
  request_info: {
    title: 'Request more information',
    confirmLabel: 'Send question',
    variant: 'primary',
    noteLabel: 'Question for the customer',
    notePlaceholder: 'e.g. Could you upload a photo of the damage?',
    noteHint: 'Sent to the customer as a message; the ticket waits for their reply.',
    noteRequired: true,
  },
};
