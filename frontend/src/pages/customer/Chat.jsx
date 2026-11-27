import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Bot, ChevronRight, MessageCircle, ShieldCheck } from 'lucide-react';
import { listTickets } from '../../api/tickets.api';
import { streamStartChat } from '../../api/chatStream';
import { listOrders } from '../../api/orders.api';
import { getErrorMessage } from '../../api/client';
import { useAsync, useDocumentTitle } from '../../hooks/useAsync';
import { Alert, Card, Select } from '../../components/ui';
import { MessageList } from '../../components/chat/MessageList';
import { ChatInput } from '../../components/chat/ChatInput';
import { StatusBadge } from '../../components/StatusBadge';
import { formatDate, timeAgo } from '../../utils/format';

const SUGGESTIONS = [
  'Where is my order?',
  'I want a refund',
  'What is the return policy for electronics?',
  'I want to talk to a human',
];

/** Start a new AI conversation; continuing happens on the ticket page. */
export default function Chat() {
  useDocumentTitle('Chat with CartCare');
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [orderRef, setOrderRef] = useState(params.get('order') || '');
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState(null);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState('');
  const orders = useAsync(() => listOrders({ limit: 50 }), []);
  const recent = useAsync(() => listTickets({ limit: 5 }), []);

  const send = async (text) => {
    // Mentioning the selected order helps the assistant (the order must be
    // named by the customer before the AI may act on it).
    const message = orderRef && !text.toUpperCase().includes(orderRef) ? `${text} (Order: ${orderRef})` : text;
    setPending(message);
    setDraft('');
    setError('');
    try {
      const result = await streamStartChat({ message, orderRef: orderRef || undefined }, { onStatus: setProgress });
      navigate(`/tickets/${result.ticket.id}`, { state: { aiUnavailable: result.aiAvailable === false, animate: true } });
    } catch (err) {
      setDraft(text);
      setError(getErrorMessage(err, 'Could not start the conversation.'));
      setPending(null);
      setProgress('');
    }
  };

  const orderOptions = (orders.data?.items || []).map((o) => ({ value: o.orderNumber, label: `${o.orderNumber} · ${o.firstItemName}` }));

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
      <section className="flex h-[75vh] min-h-[26rem] lg:h-[calc(100vh-15rem)] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm lg:col-span-2" aria-label="New conversation">
        <div className="min-h-0 flex-1 overflow-y-auto bg-slate-50/50 p-4 sm:p-6" data-scroll-container>
          {!pending ? (
            <div className="mx-auto flex max-w-md flex-col items-center py-8 text-center">
              <span className="mb-4 rounded-2xl bg-brand-50 p-3 text-brand-600"><Bot className="h-8 w-8" /></span>
              <h1 className="text-xl font-bold text-slate-900">Chat with CartCare</h1>
              <p className="mt-2 text-sm text-slate-500">
                Our AI assistant can check your orders, explain the return policy and prepare eligible refunds for you to confirm. Write in English, Hindi or Hinglish, and ask for a human specialist at any time.
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-2">
                {SUGGESTIONS.map((s) => (
                  <button key={s} type="button" onClick={() => send(s)} className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700 shadow-sm hover:border-brand-300 hover:text-brand-700">
                    {s}
                  </button>
                ))}
              </div>
              <p className="mt-8 flex items-center gap-1.5 text-xs text-slate-400">
                <ShieldCheck className="h-3.5 w-3.5" /> Refunds are always verified by our system — the assistant can't bypass policy.
              </p>
              <Link to="/policy" className="mt-2 text-xs font-medium text-brand-600 hover:text-brand-700">Read our return &amp; refund policy</Link>
            </div>
          ) : (
            <MessageList messages={[]} pendingMessage={pending} typing typingLabel={progress || undefined} />
          )}
        </div>
        {error && <div className="px-4 pb-2"><Alert tone="error">{error}</Alert></div>}
        <div className="border-t border-slate-100 bg-white px-4 pt-3">
          <div className="max-w-xs">
            <Select
              aria-label="Order this is about"
              value={orderRef}
              onChange={(e) => setOrderRef(e.target.value)}
              options={orderOptions}
              placeholder={orders.loading ? 'Loading orders…' : 'About an order? (optional)'}
              disabled={Boolean(pending) || orders.loading}
            />
          </div>
        </div>
        <ChatInput value={draft} onChange={setDraft} onSend={send} sending={Boolean(pending)} placeholder="Ask CartCare anything about your orders…" />
      </section>

      <aside>
        <Card title="Recent conversations" bodyClassName="">
          {recent.loading && <p className="p-5 text-sm text-slate-500">Loading…</p>}
          {recent.status === 'error' && <p className="p-5 text-sm text-red-600">Couldn't load conversations.</p>}
          {recent.status === 'success' && recent.data.items.length === 0 && (
            <p className="flex items-center gap-2 p-5 text-sm text-slate-500"><MessageCircle className="h-4 w-4" /> No conversations yet.</p>
          )}
          {recent.status === 'success' && recent.data.items.length > 0 && (
            <ul className="divide-y divide-slate-100">
              {recent.data.items.map((t) => (
                <li key={t.id}>
                  <Link to={`/tickets/${t.id}`} className="flex items-center justify-between gap-2 px-5 py-3 hover:bg-slate-50">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-900">{t.subject}</p>
                      <p className="text-xs text-slate-500">{t.ticketNumber} · {timeAgo(t.lastMessageAt || t.createdAt) || formatDate(t.createdAt)}</p>
                      <StatusBadge kind="ticket" status={t.status} className="mt-1" />
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-slate-300" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </aside>
    </div>
  );
}
