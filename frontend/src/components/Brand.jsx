import { Link } from 'react-router';

export function Brand({ to = '/', subtitle }) {
  return (
    <Link to={to} className="flex items-center gap-2.5">
      <img src="/logo.png" alt="" className="h-9 w-9 shrink-0" width="36" height="36" />
      <span className="leading-tight">
        <span className="block text-base font-bold text-slate-900">CartCare</span>
        {subtitle && <span className="block text-xs text-slate-500">{subtitle}</span>}
      </span>
    </Link>
  );
}
