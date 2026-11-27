import { Route, Routes } from 'react-router';
import { GuestRoute, HomeRedirect, ProtectedRoute } from './guards';
import AuthLayout from '../layouts/AuthLayout';
import CustomerLayout from '../layouts/CustomerLayout';
import Login from '../pages/auth/Login';
import Register from '../pages/auth/Register';
import Dashboard from '../pages/customer/Dashboard';
import Orders from '../pages/customer/Orders';
import OrderDetail from '../pages/customer/OrderDetail';
import Tickets from '../pages/customer/Tickets';
import NewTicket from '../pages/customer/NewTicket';
import TicketDetail from '../pages/customer/TicketDetail';
import Chat from '../pages/customer/Chat';
import Refunds from '../pages/customer/Refunds';
import Shop from '../pages/customer/Shop';
import Cart from '../pages/customer/Cart';
import AdminProducts from '../pages/admin/AdminProducts';
import AiQuality from '../pages/admin/AiQuality';
import AdminLayout from '../layouts/AdminLayout';
import AdminLogin from '../pages/admin/AdminLogin';
import AdminDashboard from '../pages/admin/AdminDashboard';
import TicketQueue from '../pages/admin/TicketQueue';
import AdminTicketDetail from '../pages/admin/AdminTicketDetail';
import Escalations from '../pages/admin/Escalations';
import EscalationDetail from '../pages/admin/EscalationDetail';
import AdminRefunds from '../pages/admin/AdminRefunds';
import { AdminOrders, AdminOrderDetail } from '../pages/admin/AdminOrders';
import { AuditLogPage, UsersPage } from '../pages/admin/AdminOnly';
import NotFound from '../pages/NotFound';
import PolicyPage from '../pages/PolicyPage';

export default function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<HomeRedirect />} />
      {/* Public: the policy source must be inspectable by anyone. */}
      <Route path="/policy" element={<PolicyPage />} />

      <Route element={<GuestRoute />}>
        <Route element={<AuthLayout />}>
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/admin/login" element={<AdminLogin />} />
        </Route>
      </Route>

      {/* Customer area — UX guard only; the API authorizes every request. */}
      <Route element={<ProtectedRoute roles={['customer']} />}>
        <Route element={<CustomerLayout />}>
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/shop" element={<Shop />} />
          <Route path="/cart" element={<Cart />} />
          <Route path="/orders" element={<Orders />} />
          <Route path="/orders/:orderRef" element={<OrderDetail />} />
          <Route path="/chat" element={<Chat />} />
          <Route path="/tickets" element={<Tickets />} />
          <Route path="/tickets/new" element={<NewTicket />} />
          <Route path="/tickets/:id" element={<TicketDetail />} />
          <Route path="/refunds" element={<Refunds />} />
        </Route>
      </Route>

      {/* Staff console (agents + admins). */}
      <Route element={<ProtectedRoute roles={['agent', 'admin']} loginPath="/admin/login" />}>
        <Route element={<AdminLayout />}>
          <Route path="/admin" element={<AdminDashboard />} />
          <Route path="/admin/tickets" element={<TicketQueue />} />
          <Route path="/admin/tickets/:id" element={<AdminTicketDetail />} />
          <Route path="/admin/escalations" element={<Escalations />} />
          <Route path="/admin/escalations/:id" element={<EscalationDetail />} />
          <Route path="/admin/refunds" element={<AdminRefunds />} />
          <Route path="/admin/orders" element={<AdminOrders />} />
          <Route path="/admin/orders/:orderRef" element={<AdminOrderDetail />} />
          <Route path="/admin/products" element={<AdminProducts />} />
          <Route path="/admin/ai-quality" element={<AiQuality />} />
          {/* Admin only */}
          <Route element={<ProtectedRoute roles={['admin']} loginPath="/admin/login" />}>
            <Route path="/admin/users" element={<UsersPage />} />
            <Route path="/admin/audit-logs" element={<AuditLogPage />} />
          </Route>
        </Route>
      </Route>

      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
