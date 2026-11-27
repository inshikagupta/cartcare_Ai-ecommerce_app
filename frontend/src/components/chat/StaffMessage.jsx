import { Bot, Headset, Info, ShieldAlert, UserRound, Wrench } from 'lucide-react';
import { Badge } from '../ui';
import { StatusBadge } from '../StatusBadge';
import { formatDateTime, formatINR, formatTime } from '../../utils/format';

/**
 * Staff view of a conversation message. Unlike the customer view it shows:
 *  - internal tool-call records (args + result) so staff can audit the AI;
 *  - guardrail flags: suspected prompt injection, corrected AI replies.
 * The customer is on the left, staff/AI replies on the right.
 */
function Time({ value }) {
  return <time dateTime={value} title={formatDateTime(value)} className="text-[11px] text-slate-400">{formatTime(value)}</time>;
}

function Json({ value }) {
  return (
    <pre className="mt-1 max-h-64 overflow-auto rounded-md bg-slate-900 p-2.5 text-[11px] leading-relaxed text-slate-100">
      {JSON.stringify(value, null, 2)}
    </pre>
  );
}

function ToolCall({ message }) {
  const { tool, ok, errorCode, args, result } = message.metadata || {};
  return (
    <details className="group mx-auto max-w-2xl rounded-lg border border-dashed border-slate-300 bg-white px-3 py-2 text-xs">
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 text-slate-600">
        <Wrench className="h-3.5 w-3.5 text-slate-400" />
        <span className="font-mono font-medium text-slate-800">{tool}</span>
        {ok ? <Badge tone="green">ok</Badge> : <Badge tone="red">{errorCode || 'error'}</Badge>}
        <span className="ml-auto flex items-center gap-2">
          <Time value={message.createdAt} />
          <span className="text-brand-600 group-open:hidden">Show details</span>
          <span className="hidden text-brand-600 group-open:inline">Hide</span>
        </span>
      </summary>
      <div className="mt-2 grid gap-2 md:grid-cols-2">
        <div><p className="font-medium text-slate-500">Arguments (from the model)</p><Json value={args} /></div>
        <div><p className="font-medium text-slate-500">Result (from the backend)</p><Json value={result} /></div>
      </div>
    </details>
  );
}

export function StaffMessage({ message, customerName }) {
  const { senderType, content, createdAt, senderName, metadata = {} } = message;

  if (senderType === 'tool') return <ToolCall message={message} />;

  if (senderType === 'system') {
    return (
      <div className="flex justify-center">
        <div className="flex max-w-xl items-start gap-2 rounded-xl bg-slate-100 px-3 py-2 text-xs text-slate-600">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
          <div>
            <p className="whitespace-pre-wrap break-words">{content}</p>
            {metadata.refundStatus && <div className="mt-1"><StatusBadge kind="refund" status={metadata.refundStatus} /></div>}
            <Time value={createdAt} />
          </div>
        </div>
      </div>
    );
  }

  const fromCustomer = senderType === 'customer';
  const Icon = fromCustomer ? UserRound : senderType === 'agent' ? Headset : Bot;
  const label = fromCustomer ? `${customerName || 'Customer'} · Customer` : senderType === 'agent' ? `${senderName} · Agent` : 'CartCare · AI';
  const bubble = fromCustomer
    ? 'border-slate-200 bg-white'
    : senderType === 'agent'
      ? 'border-emerald-200 bg-emerald-50'
      : 'border-brand-100 bg-brand-50';

  return (
    <div className={`flex gap-2 ${fromCustomer ? 'pr-10' : 'flex-row-reverse pl-10'}`}>
      <span className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-200 text-slate-700"><Icon className="h-4 w-4" /></span>
      <div className={`max-w-[85%] rounded-2xl border px-4 py-2.5 shadow-sm sm:max-w-[75%] ${bubble}`}>
        <p className="mb-1 text-xs font-semibold text-slate-500">{label}</p>
        <p className="whitespace-pre-wrap break-words text-sm text-slate-800">{content}</p>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {metadata.injectionSuspected && (
            <Badge tone="red"><ShieldAlert className="h-3 w-3" /> Possible prompt injection ({(metadata.injectionPatterns || []).join(', ')})</Badge>
          )}
          {metadata.replyCorrected && <Badge tone="amber">Reply corrected by guardrail: {metadata.replyCorrected}</Badge>}
          {metadata.refundStatus && <StatusBadge kind="refund" status={metadata.refundStatus} />}
          {metadata.amountPaise ? <span className="text-xs text-slate-500">{formatINR(metadata.amountPaise)}</span> : null}
          {metadata.toolsUsed?.length > 0 && <span className="text-[11px] text-slate-400">tools: {metadata.toolsUsed.join(', ')}</span>}
        </div>
        <Time value={createdAt} />
      </div>
    </div>
  );
}
