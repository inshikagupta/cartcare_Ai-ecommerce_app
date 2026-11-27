import { useEffect, useRef, useState } from 'react';
import { Bot, Headset, Info, ThumbsDown, ThumbsUp, UserRound } from 'lucide-react';
import { StatusBadge } from '../StatusBadge';
import { Badge } from '../ui';
import { FormattedText } from './FormattedText';
import { OrderCard, RefundActionCard } from './ChatCards';
import { formatDateTime, formatINR, formatTime } from '../../utils/format';

/**
 * Message text is rendered as React text (FormattedText only adds bold and
 * lists). Never use dangerouslySetInnerHTML for user or AI content.
 */
function StatusIndicators({ metadata }) {
  if (!metadata) return null;
  const { refundStatus, amountPaise, escalationId, ticketStatus, actionId } = metadata;
  // A refund proposal has its own card; its amount is not a refund status.
  if (actionId && !refundStatus && !escalationId) return null;
  if (!refundStatus && !escalationId) return null;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5">
      {refundStatus && (
        <>
          <StatusBadge kind="refund" status={refundStatus} />
          {amountPaise ? <span className="text-xs font-medium text-slate-600">{formatINR(amountPaise)}</span> : null}
        </>
      )}
      {escalationId && ticketStatus === 'escalated' && <Badge tone="purple">Escalated to a specialist</Badge>}
    </div>
  );
}

function Timestamp({ value, className = '' }) {
  return (
    <time dateTime={value} title={formatDateTime(value)} className={`text-[11px] ${className}`}>
      {formatTime(value)}
    </time>
  );
}

/** Reveals a freshly arrived reply progressively (respects reduced motion). */
function useTypewriter(text, active) {
  const [shown, setShown] = useState(active ? 0 : text.length);
  useEffect(() => {
    if (!active || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setShown(text.length);
      return undefined;
    }
    const step = Math.max(2, Math.ceil(text.length / 60)); // ~1 s for any length
    const timer = setInterval(() => {
      setShown((n) => {
        if (n + step >= text.length) clearInterval(timer);
        return Math.min(text.length, n + step);
      });
    }, 16);
    return () => clearInterval(timer);
  }, [text, active]);
  return { text: text.slice(0, shown), done: shown >= text.length };
}

function FeedbackButtons({ message, onRate }) {
  const [askComment, setAskComment] = useState(false);
  const [comment, setComment] = useState('');
  const [saving, setSaving] = useState(false);
  const rating = message.feedback;

  const rate = async (value, text) => {
    setSaving(true);
    try {
      await onRate(message, value, text);
      setAskComment(value === 'down' && !text);
      if (text) setComment('');
    } finally {
      setSaving(false);
    }
  };

  const btn = (value, Icon, label) => (
    <button
      type="button"
      onClick={() => rate(value)}
      disabled={saving}
      aria-pressed={rating === value}
      aria-label={label}
      title={label}
      className={`rounded-md p-1 transition ${rating === value ? 'bg-brand-100 text-brand-700' : 'text-slate-400 hover:bg-slate-100 hover:text-slate-600'}`}
    >
      <Icon className="h-3.5 w-3.5" />
    </button>
  );

  return (
    <div className="mt-1">
      <div className="flex items-center gap-0.5">
        {btn('up', ThumbsUp, 'Helpful')}
        {btn('down', ThumbsDown, 'Not helpful')}
        {rating && !askComment && <span className="ml-1 text-[11px] text-slate-400">Thanks for the feedback</span>}
      </div>
      {askComment && (
        <form
          className="mt-1 flex gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (comment.trim()) rate('down', comment.trim());
          }}
        >
          <label htmlFor={`fb-${message.id}`} className="sr-only">What went wrong?</label>
          <input
            id={`fb-${message.id}`}
            value={comment}
            maxLength={1000}
            onChange={(e) => setComment(e.target.value)}
            placeholder="What went wrong? (optional)"
            className="min-w-0 flex-1 rounded-md border border-slate-300 px-2 py-1 text-xs focus:border-brand-500 focus:outline-none"
          />
          <button type="submit" disabled={saving || !comment.trim()} className="rounded-md bg-slate-800 px-2 text-xs text-white disabled:opacity-50">Send</button>
          <button type="button" onClick={() => setAskComment(false)} className="px-1 text-xs text-slate-500">Skip</button>
        </form>
      )}
    </div>
  );
}

/**
 * chat (optional, customer conversation only):
 *   { actionsById, onConfirm, onCancel, busyAction, onRate, animateId }
 */
export function MessageBubble({ message, pending = false, chat }) {
  const { senderType, content, createdAt, metadata } = message;

  if (senderType === 'system') {
    return (
      <div className="flex justify-center px-2">
        <div className="flex max-w-xl items-start gap-2 rounded-xl bg-slate-100 px-3 py-2 text-xs text-slate-600">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
          <div>
            <p className="whitespace-pre-wrap break-words">{content}</p>
            <StatusIndicators metadata={metadata} />
            <Timestamp value={createdAt} className="mt-1 block text-slate-400" />
          </div>
        </div>
      </div>
    );
  }

  if (senderType === 'customer') {
    return (
      <div className="flex justify-end gap-2 pl-10">
        <div className={`max-w-[85%] rounded-2xl rounded-br-md bg-brand-600 px-4 py-2.5 text-white shadow-sm sm:max-w-[70%] ${pending ? 'opacity-70' : ''}`}>
          <p className="whitespace-pre-wrap break-words text-sm">{content}</p>
          <div className="mt-1 text-right text-brand-100">
            {pending ? <span className="text-[11px]">Sending…</span> : <Timestamp value={createdAt} />}
          </div>
        </div>
        <span className="mt-1 hidden h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-100 text-brand-700 sm:flex" aria-hidden="true">
          <UserRound className="h-4 w-4" />
        </span>
      </div>
    );
  }

  const isAgent = senderType === 'agent';
  return <AssistantBubble message={message} isAgent={isAgent} chat={chat} />;
}

function AssistantBubble({ message, isAgent, chat }) {
  const { content, createdAt, senderName, metadata } = message;
  const animating = chat?.animateId === message.id;
  const typed = useTypewriter(content, animating);
  const rootRef = useRef(null);
  // Keep the newest reply (and its cards) in view once it has been revealed.
  useEffect(() => {
    if (!animating || !typed.done) return;
    const container = rootRef.current?.closest('[data-scroll-container]');
    if (container) container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' });
  }, [animating, typed.done]);
  const action = metadata?.actionId ? chat?.actionsById?.[metadata.actionId] : null;
  const Icon = isAgent ? Headset : Bot;
  const who = isAgent ? `${senderName || 'Support'} · Support specialist` : 'CartCare · AI assistant';

  return (
    <div ref={rootRef} className="flex gap-2 pr-10">
      <span className={`mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${isAgent ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-700'}`} aria-hidden="true">
        <Icon className="h-4 w-4" />
      </span>
      <div className={`max-w-[85%] rounded-2xl rounded-bl-md border px-4 py-2.5 shadow-sm sm:max-w-[70%] ${isAgent ? 'border-emerald-200 bg-emerald-50' : 'border-slate-200 bg-white'}`}>
        <p className={`mb-1 text-xs font-semibold ${isAgent ? 'text-emerald-800' : 'text-slate-500'}`}>{who}</p>
        <FormattedText text={typed.text} className="text-slate-800" />
        {typed.done && (
          <>
            <StatusIndicators metadata={metadata} />
            {metadata?.orderNumbers?.map((n) => <OrderCard key={n} orderNumber={n} />)}
            {action && <RefundActionCard action={action} onConfirm={chat.onConfirm} onCancel={chat.onCancel} busy={chat.busyAction?.id === action.id ? chat.busyAction.kind : null} />}
          </>
        )}
        <div className="flex items-end justify-between gap-2">
          <Timestamp value={createdAt} className="mt-1 block text-slate-400" />
          {!isAgent && chat?.onRate && typed.done && <FeedbackButtons message={message} onRate={chat.onRate} />}
        </div>
      </div>
    </div>
  );
}

export function TypingIndicator({ label = 'CartCare is thinking…' }) {
  return (
    <div className="flex items-center gap-2 pr-10" role="status" aria-live="polite">
      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-200 text-slate-700" aria-hidden="true">
        <Bot className="h-4 w-4" />
      </span>
      <div className="flex items-center gap-2 rounded-2xl rounded-bl-md border border-slate-200 bg-white px-4 py-3 shadow-sm">
        <span className="flex gap-1" aria-hidden="true">
          {[0, 150, 300].map((delay) => (
            <span key={delay} className="h-2 w-2 animate-bounce rounded-full bg-slate-400" style={{ animationDelay: `${delay}ms` }} />
          ))}
        </span>
        <span className="text-xs text-slate-500">{label}</span>
      </div>
    </div>
  );
}
