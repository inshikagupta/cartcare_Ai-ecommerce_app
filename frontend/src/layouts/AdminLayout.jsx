import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { Boxes, Gauge, Inbox, LayoutDashboard, LogOut, Menu, Package, ReceiptIndianRupee, ScrollText, ShieldAlert, Users, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { NotificationBell } from '../components/NotificationBell';
import { Badge } from '../components/ui';

const NAV = [
  { to: '/admin', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/admin/tickets', label: 'Tickets', icon: Inbox },
  { to: '/admin/escalations', label: 'Escalations', icon: ShieldAlert },
  { to: '/admin/refunds', label: 'Refunds', icon: ReceiptIndianRupee },
  { to: '/admin/orders', label: 'Orders', icon: Package },
  { to: '/admin/products', label: 'Products', icon: Boxes },
  { to: '/admin/ai-quality', label: 'AI quality', icon: Gauge },
  // Admin-only pages (the API also enforces admin role).
  { to: '/admin/users', label: 'Users', icon: Users, adminOnly: true },
  { to: '/admin/audit-logs', label: 'Audit log', icon: ScrollText, adminOnly: true },
];

const linkClasses = ({ isActive }) =>
  `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
    isActive ? 'bg-brand-500/15 text-brand-200 ring-1 ring-inset ring-brand-400/30' : 'text-slate-300 hover:bg-white/5 hover:text-white'
  }`;

function SidebarNav({ isAdmin }) {
  return (
    <nav className="space-y-1" aria-label="Staff">
      {NAV.filter((n) => !n.adminOnly || isAdmin).map(({ to, label, icon: Icon, end }) => (
        <NavLink key={to} to={to} end={end} className={linkClasses}>
          <Icon className="h-4 w-4" aria-hidden="true" /> {label}
        </NavLink>
      ))}
    </nav>
  );
}

export default function AdminLayout() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const isAdmin = user.role === 'admin';

  useEffect(() => setOpen(false), [location.pathname]);

  const handleLogout = async () => {
    await logout();
    navigate('/admin/login', { replace: true });
  };

  const brand = (
    <div className="flex items-center gap-2.5 px-2">
      <img src="/logo.png" alt="" className="h-9 w-9 shrink-0" width="36" height="36" />
      <span className="leading-tight">
        <span className="block font-bold text-white">CartCare</span>
        <span className="block text-xs text-slate-400">Support console</span>
      </span>
    </div>
  );

  return (
    <div className="min-h-screen lg:pl-64">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 hidden w-64 flex-col bg-slate-900 px-4 py-5 lg:flex">
        {brand}
        <div className="mt-8 flex-1"><SidebarNav isAdmin={isAdmin} /></div>
        <div className="border-t border-white/10 pt-4">
          <p className="truncate px-2 text-sm font-medium text-white">{user.name}</p>
          <div className="mt-1 flex items-center justify-between px-2">
            <Badge tone={isAdmin ? 'purple' : 'blue'}>{isAdmin ? 'Admin' : 'Support agent'}</Badge>
            <button type="button" onClick={handleLogout} className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white" aria-label="Log out" title="Log out">
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Top bar */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-6">
        <button type="button" className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu">
          <Menu className="h-6 w-6" />
        </button>
        <span className="text-sm text-slate-500 lg:block">Signed in as <strong className="font-medium text-slate-700">{user.email}</strong></span>
        <NotificationBell />
      </header>

      {/* Mobile drawer */}
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/50" onClick={() => setOpen(false)} aria-hidden="true" />
          <aside className="absolute inset-y-0 left-0 flex w-72 flex-col bg-slate-900 px-4 py-5">
            <div className="flex items-center justify-between">
              {brand}
              <button type="button" onClick={() => setOpen(false)} className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10" aria-label="Close menu"><X className="h-5 w-5" /></button>
            </div>
            <div className="mt-8 flex-1"><SidebarNav isAdmin={isAdmin} /></div>
            <button type="button" onClick={handleLogout} className="flex items-center gap-2 px-3 py-2 text-sm text-slate-300 hover:text-white"><LogOut className="h-4 w-4" /> Log out</button>
          </aside>
        </div>
      )}

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
        <Outlet />
      </main>
    </div>
  );
}
