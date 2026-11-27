import { Navigate, Outlet, useLocation } from 'react-router';
import { CloudOff, RefreshCw } from 'lucide-react';
import { homePathFor, useAuth } from '../context/AuthContext';
import { Button, PageLoader } from '../components/ui';

/**
 * Shown when the session could not be checked because the service is down.
 * The user is NOT logged out — they retry once the service is back.
 */
function ServiceUnavailable() {
  const { sessionCheckError, retrySessionCheck } = useAuth();
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center" role="alert">
      <CloudOff className="h-10 w-10 text-slate-400" />
      <h1 className="text-xl font-semibold text-slate-900">We can't reach CartCare right now</h1>
      <p className="max-w-md text-sm text-slate-500">{sessionCheckError} You are still signed in — try again in a moment.</p>
      <Button className="mt-2" onClick={() => retrySessionCheck()}><RefreshCw className="h-4 w-4" /> Try again</Button>
    </main>
  );
}

/**
 * Shows child routes only to signed-in users with one of `roles`.
 * This is UX only — the backend authorizes every request independently.
 */
export function ProtectedRoute({ roles, loginPath = '/login' }) {
  const { user, initializing, sessionCheckError } = useAuth();
  const location = useLocation();

  if (initializing) return <PageLoader label="Checking your session…" />;
  if (sessionCheckError) return <ServiceUnavailable />;
  if (!user) return <Navigate to={loginPath} replace state={{ from: location.pathname + location.search }} />;
  if (roles && !roles.includes(user.role)) return <Navigate to={homePathFor(user)} replace />;
  return <Outlet />;
}

/** Login/register pages: already signed-in users go to their home page. */
export function GuestRoute() {
  const { user, initializing, sessionCheckError } = useAuth();
  if (initializing) return <PageLoader label="Checking your session…" />;
  if (sessionCheckError) return <ServiceUnavailable />;
  if (user) return <Navigate to={homePathFor(user)} replace />;
  return <Outlet />;
}

export function HomeRedirect() {
  const { user, initializing, sessionCheckError } = useAuth();
  if (initializing) return <PageLoader />;
  if (sessionCheckError) return <ServiceUnavailable />;
  return <Navigate to={homePathFor(user)} replace />;
}
