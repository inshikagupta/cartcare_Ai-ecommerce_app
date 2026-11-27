import { Link } from 'react-router';
import { ArrowLeft, FileText } from 'lucide-react';
import { useAuth, homePathFor } from '../context/AuthContext';
import { useAsync, useDocumentTitle } from '../hooks/useAsync';
import { getPolicy } from '../api/policies.api';
import { Brand } from '../components/Brand';
import { Badge, Card, ErrorState, PageLoader } from '../components/ui';
import { formatINR } from '../utils/format';

/**
 * Renders the policy Markdown as plain React elements (headings, bullets,
 * paragraphs). No HTML from the document is ever injected into the page.
 */
function PolicyDocument({ markdown }) {
  const blocks = [];
  let list = null;
  const flush = () => {
    if (list) blocks.push(<ul key={`ul-${blocks.length}`} className="ml-5 list-disc space-y-1 text-sm text-slate-700">{list}</ul>);
    list = null;
  };
  markdown.split('\n').forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('<!--')) return flush();
    if (line.startsWith('# ')) return; // title shown in the page header
    if (line.startsWith('## ')) {
      flush();
      blocks.push(<h2 key={i} className="mt-6 text-lg font-semibold text-slate-900">{line.slice(3)}</h2>);
      return undefined;
    }
    if (line.startsWith('- ')) {
      (list ||= []).push(<li key={i}>{line.slice(2)}</li>);
      return undefined;
    }
    flush();
    blocks.push(<p key={i} className="mt-2 text-sm text-slate-600">{line}</p>);
    return undefined;
  });
  flush();
  return <div>{blocks}</div>;
}

export default function PolicyPage() {
  useDocumentTitle('Return & refund policy');
  const { user } = useAuth();
  const { status, data, error, reload } = useAsync(() => getPolicy(), []);

  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between px-4 sm:px-6">
          <Brand to={homePathFor(user)} />
          <Link to={homePathFor(user)} className="inline-flex items-center gap-1 text-sm font-medium text-slate-600 hover:text-slate-900">
            <ArrowLeft className="h-4 w-4" /> Back
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
        <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900"><FileText className="h-6 w-6 text-brand-600" /> Return &amp; refund policy</h1>
        <p className="mt-1 text-sm text-slate-500">The same policy our support team and AI assistant follow.</p>

        {status === 'loading' && <PageLoader />}
        {status === 'error' && <div className="mt-6"><ErrorState message={error} onRetry={reload} /></div>}
        {status === 'success' && (
          <div className="mt-6 space-y-6">
            <Card title="At a glance" bodyClassName="">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                    <tr><th className="px-5 py-2.5 font-medium">Category</th><th className="px-5 py-2.5 font-medium">Returns</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.rules.map((r) => (
                      <tr key={r.category}>
                        <td className="px-5 py-2.5 text-slate-800">{r.displayName}</td>
                        <td className="px-5 py-2.5">{r.isReturnable ? <Badge tone="green">{r.returnWindowDays} days after delivery</Badge> : <Badge tone="gray">Non-returnable</Badge>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
                Refunds above {formatINR(data.autoApprovalLimitPaise)} are reviewed by a support specialist.
              </p>
            </Card>
            <Card title="Full policy">
              <PolicyDocument markdown={data.document} />
            </Card>
          </div>
        )}
      </main>
    </div>
  );
}
