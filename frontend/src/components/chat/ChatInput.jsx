import { useEffect, useRef } from 'react';
import { SendHorizontal } from 'lucide-react';
import { Button } from '../ui';

export const MAX_MESSAGE_LENGTH = 2000;

/**
 * Enter sends, Shift+Enter adds a new line. The draft is controlled by the
 * parent so it can be kept if sending fails.
 */
export function ChatInput({ value, onChange, onSend, sending, disabled, placeholder = 'Type your message…' }) {
  const ref = useRef(null);
  const trimmed = value.trim();
  const tooLong = value.length > MAX_MESSAGE_LENGTH;
  const canSend = Boolean(trimmed) && !tooLong && !sending && !disabled;

  // Auto-grow up to ~6 lines.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [value]);

  const submit = (e) => {
    e.preventDefault();
    if (canSend) onSend(trimmed);
  };

  return (
    <form onSubmit={submit} className="border-t border-slate-200 bg-white p-3 sm:p-4">
      <div className="flex items-end gap-2">
        <label htmlFor="chat-input" className="sr-only">Message</label>
        <textarea
          id="chat-input"
          ref={ref}
          rows={1}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) submit(e);
          }}
          placeholder={placeholder}
          className="block max-h-40 min-h-[42px] w-full resize-none rounded-xl border border-slate-300 px-3 py-2.5 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100 disabled:bg-slate-50"
        />
        <Button type="submit" loading={sending} disabled={!canSend} className="h-[42px] shrink-0" aria-label="Send message">
          {!sending && <SendHorizontal className="h-4 w-4" />}
          <span className="hidden sm:inline">Send</span>
        </Button>
      </div>
      <div className="mt-1.5 flex justify-between text-[11px] text-slate-400">
        <span>Enter to send · Shift+Enter for a new line</span>
        <span className={tooLong ? 'font-medium text-red-600' : ''}>
          {value.length}/{MAX_MESSAGE_LENGTH}
        </span>
      </div>
    </form>
  );
}
