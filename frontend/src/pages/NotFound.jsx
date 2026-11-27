import { useAuth, homePathFor } from '../context/AuthContext';
import { LinkButton } from '../components/ui';
import { useDocumentTitle } from '../hooks/useAsync';

export default function NotFound() {
  useDocumentTitle('Page not found');
  const { user } = useAuth();
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-3 p-4 text-center">
      <p className="text-5xl font-bold text-brand-600">404</p>
      <h1 className="text-xl font-semibold text-slate-900">Page not found</h1>
      <p className="text-sm text-slate-500">The page you're looking for doesn't exist or was moved.</p>
      <LinkButton to={homePathFor(user)} className="mt-2">Go home</LinkButton>
    </main>
  );
}
