import { Link, Outlet } from 'react-router';
import { Brand } from '../components/Brand';

export default function AuthLayout() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-b from-brand-50 to-slate-50 px-4 py-10">
      <div className="mb-8">
        <Brand to="/" subtitle="Customer support" />
      </div>
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <Outlet />
      </div>
      <p className="mt-6 text-center text-xs text-slate-400">
        Demo application · no real payments are made ·{' '}
        <Link to="/policy" className="font-medium text-slate-500 hover:text-slate-700">Return &amp; refund policy</Link>
      </p>
    </div>
  );
}
