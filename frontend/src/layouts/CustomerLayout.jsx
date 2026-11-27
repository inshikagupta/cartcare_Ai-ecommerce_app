import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import {
  FileText, LayoutDashboard, LifeBuoy, LogOut, Menu, MessageCircle, Package, ReceiptIndianRupee, ShoppingBag, ShoppingCart, X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { Brand } from '../components/Brand';
import { NotificationBell } from '../components/NotificationBell';

/** Sidebar sections — shopping first, then support. */
const SECTIONS = [
  {
    title: 'Shopping',
    items: [
      { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { to: '/shop', label: 'Shop', icon: ShoppingBag },
      { to: '/cart', label: 'Cart', icon: ShoppingCart, badge: 'cart' },
      { to: '/orders', label: 'My orders', icon: Package },
    ],
  },
  {
    title: 'Help & support',
    items: [
      { to: '/chat', label: 'Chat with CartCare', icon: MessageCircle },
      { to: '/tickets', label: 'Support tickets', icon: LifeBuoy },
      { to: '/refunds', label: 'Refunds', icon: ReceiptIndianRupee },
    ],
  },
];

const linkClasses = ({ isActive }) =>
  `group flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
    isActive ? 'bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-100' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
  }`;

function SidebarContent({ user, onLogout }) {
  const { count } = useCart();
  return (
    <div className="flex h-full flex-col">
      <div className="px-2"><Brand to="/dashboard" subtitle="Shop & support" /></div>

      <nav className="mt-8 flex-1 space-y-6 overflow-y-auto" aria-label="Main">
        {SECTIONS.map((section) => (
          <div key={section.title}>
            <p className="px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400">{section.title}</p>
            <div className="mt-2 space-y-1">
              {section.items.map(({ to, label, icon: Icon, badge }) => (
                <NavLink key={to} to={to} className={linkClasses} {...(badge === 'cart' ? { 'aria-label': `Cart${count ? ` (${count} items)` : ''}` } : {})}>
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="flex-1">{label}</span>
                  {badge === 'cart' && count > 0 && (
                    <span className="rounded-full bg-brand-600 px-2 py-0.5 text-[11px] font-bold text-white">{count > 99 ? '99+' : count}</span>
                  )}
                </NavLink>
              ))}
            </div>
          </div>
        ))}
      </nav>

      <div className="space-y-3 border-t border-slate-200 pt-4">
        <Link to="/policy" className="flex items-center gap-2 px-3 text-xs font-medium text-slate-500 hover:text-brand-700">
          <FileText className="h-3.5 w-3.5" /> Return &amp; refund policy
        </Link>
        <div className="flex items-center gap-3 rounded-lg bg-slate-50 p-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-100 text-sm font-semibold text-brand-700" aria-hidden="true">
            {user.name.charAt(0).toUpperCase()}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-slate-900">{user.name}</p>
            <p className="truncate text-xs text-slate-500">{user.email}</p>
          </div>
          <button type="button" onClick={onLogout} className="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-slate-700" aria-label="Log out" title="Log out">
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

export default function CustomerLayout() {
  const { user, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => setMenuOpen(false), [location.pathname]);

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="min-h-screen lg:pl-64">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-slate-200 bg-white px-4 py-5 lg:block">
        <SidebarContent user={user} onLogout={handleLogout} />
      </aside>

      {/* Top bar */}
      <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur sm:px-6">
        <div className="flex items-center gap-2">
          <button type="button" className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden" onClick={() => setMenuOpen(true)} aria-label="Toggle menu" aria-expanded={menuOpen}>
            <Menu className="h-6 w-6" />
          </button>
          <span className="lg:hidden"><Brand to="/dashboard" /></span>
        </div>
        <div className="flex items-center gap-1">
          <Link to="/shop" className="hidden rounded-lg px-3 py-1.5 text-sm font-medium text-brand-700 hover:bg-brand-50 sm:inline-flex">Continue shopping</Link>
          <NotificationBell />
        </div>
      </header>

      {/* Mobile drawer */}
      {menuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setMenuOpen(false)} aria-hidden="true" />
          <aside className="absolute inset-y-0 left-0 w-72 bg-white px-4 py-5 shadow-xl">
            <button type="button" onClick={() => setMenuOpen(false)} className="absolute right-3 top-4 rounded-lg p-1.5 text-slate-500 hover:bg-slate-100" aria-label="Close menu">
              <X className="h-5 w-5" />
            </button>
            <div className="h-full" role="navigation" aria-label="Mobile">
              <SidebarContent user={user} onLogout={handleLogout} />
            </div>
          </aside>
        </div>
      )}

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        <Outlet />
      </main>
    </div>
  );
}
