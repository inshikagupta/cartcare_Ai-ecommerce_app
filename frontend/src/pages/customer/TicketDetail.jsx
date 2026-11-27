import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { Bot, Headset, UserRoundCog } from 'lucide-react';
import { useAsync, useDocumentTitle } from '../../hooks/useAsync';
import { cancelAction, confirmAction, getTicket, rateMessage, requestHuman } from '../../api/tickets.api';
import { streamChatMessage } from '../../api/chatStream';
import { listOrders } from '../../api/orders.api';
import { getErrorMessage } from '../../api/client';
import { Alert, Button, Card, DetailList, ErrorState, PageHeader, PageLoader } from '../../components/ui';
import { StatusBadge } from '../../components/StatusBadge';
import { MessageList } from '../../components/chat/MessageList';
import { ChatInput } from '../../components/chat/ChatInput';
import { QuickReplies, suggestReplies } from '../../components/chat/QuickReplies';
import { formatDate, formatINR, humanize } from '../../utils/format';

const POLL_MS = 15000;
const AI_UNAVAILABLE_WARNING = 'Our assistant is temporarily unavailable. Your message was saved.';

/** Same rule as the backend (chat.service isAiHandled) — for display only. */
const isAiHandled = (t) => ['open', 'resolved'].includes(t.status) || (t.status === 'in_progress' && !t.isAssigned);

function ModeBanner({ ticket }) {
  if (ticket.status === 'closed') return <Alert tone="info">This ticket is closed. Create a new ticket if you need more help.</Alert>;
  if (ticket.status === 'awaiting_customer') return <Alert tone="warning" title="We need more information">Please reply below so our specialist can continue.</Alert>;
  if (ticket.status === 'escalated') return <Alert tone="info" title="A support specialist is reviewing this">You'll be notified when they reply. You can still add details below.</Alert>;
  if (ticket.status === 'resolved') return <Alert tone="success">This ticket is resolved. Reply to reopen it.</Alert>;
  return null;
}

export default function TicketDetail() {
  const { id } = useParams();
  const { status, data: ticket, error, reload, setData } = useAsync(() => getTicket(id), [id]);
  const [draft, setDraft] = useState('');
  const [pendingMessage, setPendingMessage] = useState(null);
  const [sendError, setSendError] = useState('');
  const [progress, setProgress] = useState('');
  const [busyAction, setBusyAction] = useState(null); // { id, kind: 'confirm' | 'cancel' }
  const [askingHuman, setAskingHuman] = useState(false);
  const location = useLocation();
  // Carried over when the conversation was just started from the Chat page.
  const [aiWarning, setAiWarning] = useState(location.state?.aiUnavailable ? AI_UNAVAILABLE_WARNING : '');
  // The reply that just arrived is revealed with a typewriter effect.
  const [animateId, setAnimateId] = useState(location.state?.animate ? 'latest' : null);
  const recentOrders = useAsync(() => listOrders({ limit: 5 }), []);
  useDocumentTitle(ticket ? ticket.ticketNumber : 'Ticket');

  const busy = Boolean(pendingMessage || busyAction || askingHuman);

  // Poll for replies from support staff while the ticket is active.
  useEffect(() => {
    if (!ticket || ticket.status === 'closed' || busy) return undefined;
    const timer = setInterval(() => document.visibilityState === 'visible' && reload({ silent: true }), POLL_MS);
    return () => clearInterval(timer);
  }, [ticket, busy, reload]);

  const lastMessageId = ticket?.messages.at(-1)?.id;
  const send = useCallback(
    async (text) => {
      setPendingMessage(text);
      setDraft('');
      setSendError('');
      setAiWarning('');
      setProgress('');
      try {
        const result = await streamChatMessage(id, text, { onStatus: setProgress });
        const latest = result.ticket.messages.at(-1);
        if (latest && latest.id !== lastMessageId && latest.senderType === 'ai') setAnimateId(latest.id);
        setData(result.ticket);
        if (result.aiAvailable === false) setAiWarning(AI_UNAVAILABLE_WARNING);
      } catch (err) {
        // Keep the text so the customer can retry; refresh in case it was saved.
        setDraft(text);
        setSendError(getErrorMessage(err, 'Your message could not be sent.'));
        reload({ silent: true });
      } finally {
        setPendingMessage(null);
        setProgress('');
      }
    },
    [id, setData, reload, lastMessageId]
  );

  const runAction = useCallback(
    async (action, kind) => {
      setBusyAction({ id: action.id, kind });
      setSendError('');
      try {
        const result = kind === 'confirm' ? await confirmAction(id, action.id) : await cancelAction(id, action.id);
        setData(result.ticket);
        if (result.outcome?.error) setSendError(result.outcome.error.message);
      } catch (err) {
        setSendError(getErrorMessage(err, 'That did not work. Please try again.'));
        reload({ silent: true }); // e.g. expired or already used → show the real state
      } finally {
        setBusyAction(null);
      }
    },
    [id, setData, reload]
  );

  const onRate = useCallback(
    async (message, rating, comment) => {
      try {
        await rateMessage(id, message.id, { rating, comment });
        setData((t) => ({ ...t, messages: t.messages.map((m) => (m.id === message.id ? { ...m, feedback: rating } : m)) }));
      } catch (err) {
        setSendError(getErrorMessage(err, 'Could not save your feedback.'));
        throw err;
      }
    },
    [id, setData]
  );

  const talkToHuman = async () => {
    setAskingHuman(true);
    setSendError('');
    try {
      const result = await requestHuman(id);
      setData(result.ticket);
    } catch (err) {
      setSendError(getErrorMessage(err, 'Could not reach a specialist. Please try again.'));
    } finally {
      setAskingHuman(false);
    }
  };

  const chat = useMemo(() => {
    const messages = ticket?.messages || [];
    const latestAi = [...messages].reverse().find((m) => m.senderType === 'ai');
    return {
      actionsById: Object.fromEntries((ticket?.actions || []).map((a) => [a.id, a])),
      onConfirm: (a) => runAction(a, 'confirm'),
      onCancel: (a) => runAction(a, 'cancel'),
      busyAction,
      onRate,
      animateId: animateId === 'latest' ? latestAi?.id : animateId,
    };
  }, [ticket, runAction, busyAction, onRate, animateId]);

  if (status === 'loading' && !ticket) return <PageLoader />;
  if (!ticket) {
    return (
      <>
        <PageHeader title="Ticket" backTo="/tickets" backLabel="Support tickets" />
        <ErrorState title="We couldn't load this ticket" message={error} onRetry={reload} />
      </>
    );
  }

  const aiMode = isAiHandled(ticket);
  const canAskHuman = aiMode && !ticket.hasOpenEscalation && ticket.status !== 'closed';
  const suggestions = aiMode && !busy ? suggestReplies(ticket.messages, recentOrders.data?.items) : null;

  return (
    <>
      <PageHeader
        backTo="/tickets"
        backLabel="Support tickets"
        title={ticket.subject}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge kind="ticket" status={ticket.status} /> {ticket.ticketNumber} · opened {formatDate(ticket.createdAt)}
          </span>
        }
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <section className="flex h-[75vh] min-h-[26rem] lg:h-[calc(100vh-15rem)] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm lg:col-span-2" aria-label="Conversation">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5 text-sm text-slate-600">
            <span className="flex min-w-0 items-center gap-2">
              {aiMode ? (
                <><Bot className="h-4 w-4 shrink-0 text-brand-600" /> <span className="truncate">Chatting with <strong className="font-semibold">CartCare</strong> (AI)</span></>
              ) : (
                <><Headset className="h-4 w-4 shrink-0 text-emerald-600" /> <span className="truncate">Handled by our <strong className="font-semibold">support team</strong></span></>
              )}
            </span>
            {canAskHuman && (
              <Button size="sm" variant="secondary" onClick={talkToHuman} loading={askingHuman} disabled={busy} className="shrink-0">
                {!askingHuman && <UserRoundCog className="h-4 w-4" />} Talk to a human
              </Button>
            )}
          </div>
          <div className="space-y-3 px-4 pt-3">
            <ModeBanner ticket={ticket} />
            {aiWarning && <Alert tone="warning">{aiWarning}</Alert>}
            {sendError && <Alert tone="error">{sendError}</Alert>}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto bg-slate-50/50 p-4" data-scroll-container>
            <MessageList
              messages={ticket.messages}
              pendingMessage={pendingMessage}
              typing={Boolean(pendingMessage) && aiMode}
              typingLabel={progress || undefined}
              chat={chat}
              footer={suggestions && <QuickReplies {...suggestions} onPick={send} disabled={busy} />}
            />
          </div>
          <ChatInput
            value={draft}
            onChange={setDraft}
            onSend={send}
            sending={Boolean(pendingMessage)}
            disabled={ticket.status === 'closed'}
            placeholder={ticket.status === 'closed' ? 'This ticket is closed' : aiMode ? 'Ask CartCare…' : 'Write a reply to our support team…'}
          />
        </section>

        <aside className="space-y-6">
          <Card title="Details">
            <DetailList
              items={[
                { label: 'Category', value: humanize(ticket.category) },
                { label: 'Order', value: ticket.order ? <Link to={`/orders/${ticket.order.orderNumber}`} className="font-medium text-brand-600">{ticket.order.orderNumber}</Link> : '—' },
                { label: 'Status', value: <StatusBadge kind="ticket" status={ticket.status} /> },
                { label: 'Last update', value: formatDate(ticket.updatedAt) },
              ]}
            />
          </Card>
          {ticket.refunds.length > 0 && (
            <Card title="Refunds on this ticket" bodyClassName="">
              <ul className="divide-y divide-slate-100">
                {ticket.refunds.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-2 px-5 py-3">
                    <span className="text-sm font-medium text-slate-900">{formatINR(r.amountPaise)}</span>
                    <StatusBadge kind="refund" status={r.status} />
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </aside>
      </div>
    </>
  );
}
