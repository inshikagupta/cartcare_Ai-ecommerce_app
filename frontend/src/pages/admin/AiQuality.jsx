import { useState } from 'react';
import { Link } from 'react-router';
import { Bot, ShieldAlert, ThumbsDown, ThumbsUp, UserRoundCog, WandSparkles } from 'lucide-react';
import { useAsync, useDocumentTitle } from '../../hooks/useAsync';
import { getAiQuality } from '../../api/admin.api';
import { Card, EmptyState, ErrorState, PageHeader, PageLoader, Select } from '../../components/ui';
import { formatDateTime } from '../../utils/format';

const RANGES = [
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
  { value: '90', label: 'Last 90 days' },
];

function Metric({ icon: Icon, label, value, hint, tone }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-center gap-3">
        <span className={`rounded-lg p-2 ${tone}`}><Icon className="h-5 w-5" aria-hidden="true" /></span>
        <div>
          <p className="text-xs font-medium text-slate-500">{label}</p>
          <p className="text-xl font-bold text-slate-900">{value}</p>
        </div>
      </div>
      {hint && <p className="mt-2 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

/** How well CartCare is doing: customer ratings, hand-offs and guardrail hits. */
export default function AiQuality() {
  useDocumentTitle('AI quality');
  const [days, setDays] = useState('30');
  const { status, data, error, reload } = useAsync(() => getAiQuality(Number(days)), [days]);

  if (status === 'loading' && !data) return <PageLoader />;
  if (!data) return <ErrorState message={error} onRetry={reload} />;
  const s = data.summary;
  const rated = s.thumbsUp + s.thumbsDown;
  const pct = (part, whole) => (whole ? `${Math.round((part / whole) * 100)}%` : '—');

  return (
    <>
      <PageHeader
        title="AI quality"
        description="Customer ratings of CartCare replies, hand-offs to humans and safety checks."
        actions={<Select aria-label="Time range" value={days} onChange={(e) => setDays(e.target.value)} options={RANGES} />}
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric icon={ThumbsUp} label="Satisfaction" value={s.satisfactionPercent === null ? '—' : `${s.satisfactionPercent}%`} hint={`${s.thumbsUp} 👍 · ${s.thumbsDown} 👎 (${rated} rated)`} tone="bg-emerald-50 text-emerald-600" />
        <Metric icon={Bot} label="AI replies" value={s.aiReplies} hint={`${s.correctedReplies} corrected by the reply guardrail`} tone="bg-brand-50 text-brand-600" />
        <Metric icon={UserRoundCog} label="Escalations" value={s.escalations} hint={`${s.humanRequests} from the "Talk to a human" button`} tone="bg-purple-50 text-purple-600" />
        <Metric icon={WandSparkles} label="Refund proposals confirmed" value={pct(s.refundProposalsConfirmed, s.refundProposals)} hint={`${s.refundProposalsConfirmed} of ${s.refundProposals} confirmed by customers`} tone="bg-amber-50 text-amber-600" />
      </div>
      <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Metric icon={ShieldAlert} label="Prompt-injection attempts flagged" value={s.injectionAttempts} tone="bg-red-50 text-red-600" />
        <Metric icon={Bot} label="AI outages (message saved for a human)" value={s.aiOutages} tone="bg-slate-100 text-slate-600" />
      </div>

      <Card title="Recent 👎 replies" description="Read these to improve the prompt and the policy documents." className="mt-6" bodyClassName="">
        {data.recentNegative.length === 0 ? (
          <EmptyState icon={ThumbsDown} title="No negative ratings" description="Nothing to review in this period." />
        ) : (
          <ul className="divide-y divide-slate-100">
            {data.recentNegative.map((n) => (
              <li key={n.messageId} className="px-5 py-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                  <Link to={`/admin/tickets/${n.ticketId}`} className="font-semibold text-brand-600 hover:text-brand-700">{n.ticketNumber}</Link>
                  <span>{n.customerName} · {formatDateTime(n.ratedAt)}</span>
                </div>
                <p className="mt-1.5 line-clamp-3 whitespace-pre-wrap text-sm text-slate-700">{n.reply}</p>
                {n.comment && <p className="mt-1.5 rounded-lg bg-red-50 px-3 py-1.5 text-xs text-red-800">“{n.comment}”</p>}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
