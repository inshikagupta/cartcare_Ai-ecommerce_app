import { Fragment, useEffect, useRef } from 'react';
import { MessageBubble, TypingIndicator } from './MessageBubble';
import { formatDate } from '../../utils/format';

const dayKey = (value) => new Date(value).toDateString();

/**
 * Conversation with date dividers. Scrolls to the newest message whenever
 * messages change or the assistant starts "typing". `footer` (quick replies)
 * is rendered after the last message.
 */
export function MessageList({ messages, pendingMessage, typing, typingLabel, chat, footer }) {
  const endRef = useRef(null);
  const hasFooter = Boolean(footer);

  // Scroll the conversation container (not the whole page) to the newest message.
  useEffect(() => {
    const container = endRef.current?.closest('[data-scroll-container]');
    if (container) container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' });
  }, [messages.length, pendingMessage, typing, typingLabel, hasFooter]);

  return (
    <div className="space-y-4" aria-live="polite" aria-relevant="additions">
      {messages.map((message, index) => {
        const showDay = index === 0 || dayKey(messages[index - 1].createdAt) !== dayKey(message.createdAt);
        return (
          <Fragment key={message.id}>
            {showDay && (
              <div className="flex items-center gap-3 py-1 text-xs font-medium text-slate-400">
                <span className="h-px flex-1 bg-slate-200" />
                {dayKey(message.createdAt) === new Date().toDateString() ? 'Today' : formatDate(message.createdAt)}
                <span className="h-px flex-1 bg-slate-200" />
              </div>
            )}
            <MessageBubble message={message} chat={chat} />
          </Fragment>
        );
      })}
      {pendingMessage && (
        <MessageBubble pending message={{ senderType: 'customer', content: pendingMessage, createdAt: new Date().toISOString() }} />
      )}
      {typing && <TypingIndicator label={typingLabel} />}
      {footer}
      <div ref={endRef} />
    </div>
  );
}
