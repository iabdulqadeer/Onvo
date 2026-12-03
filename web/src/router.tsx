import { createBrowserRouter, Outlet } from 'react-router-dom';
import { HomePage } from './web/HomePage';
import { UserProvider } from './web/userAuth';
import { RequireUser } from './web/RequireUser';
import { OffersPage } from './web/pages/OffersPage';
import { OrderPage } from './web/pages/OrderPage';
import { ForgotPage, SignInPage, SignUpPage } from './web/pages/AuthPages';
import { WalletPage as CustomerWalletPage } from './web/pages/WalletPage';
import { StaffProvider } from './admin/staffAuth';
import { AdminLayout } from './admin/AdminLayout';
import { AdminLoginPage, AdminTwoFactorPage } from './admin/pages/AdminSignIn';
import { AcceptInvitePage } from './admin/pages/AcceptInvitePage';
import { DashboardPage } from './admin/pages/DashboardPage';
import { OrdersPage } from './admin/pages/OrdersPage';
import { OrderDetailPage } from './admin/pages/OrderDetailPage';
import { UsersPage } from './admin/pages/UsersPage';
import { UserDetailPage } from './admin/pages/UserDetailPage';
import { PartnersPage } from './admin/pages/PartnersPage';
import { FeesPage } from './admin/pages/FeesPage';
import { WalletPage } from './admin/pages/WalletPage';
import { CompliancePage } from './admin/pages/CompliancePage';
import { StaffPage } from './admin/pages/StaffPage';
import { AuditPage } from './admin/pages/AuditPage';

const Customer = () => (
  <UserProvider>
    <Outlet />
  </UserProvider>
);
const Staff = () => (
  <StaffProvider>
    <Outlet />
  </StaffProvider>
);

export const router = createBrowserRouter([
  {
    element: <Customer />,
    children: [
      { path: '/', element: <HomePage /> },
      { path: '/signin', element: <SignInPage /> },
      { path: '/signup', element: <SignUpPage /> },
      { path: '/forgot', element: <ForgotPage /> },
      { path: '/offers', element: <RequireUser><OffersPage /></RequireUser> },
      { path: '/orders/:orderId', element: <RequireUser><OrderPage /></RequireUser> },
      { path: '/wallet', element: <RequireUser><CustomerWalletPage /></RequireUser> },
    ],
  },
  {
    element: <Staff />,
    children: [
      { path: '/admin/login', element: <AdminLoginPage /> },
      { path: '/admin/2fa', element: <AdminTwoFactorPage /> },
      { path: '/admin/accept-invite', element: <AcceptInvitePage /> },
      {
        path: '/admin',
        element: <AdminLayout />,
        children: [
          { index: true, element: <DashboardPage /> },
          { path: 'orders', element: <OrdersPage /> },
          { path: 'orders/:orderId', element: <OrderDetailPage /> },
          { path: 'users', element: <UsersPage /> },
          { path: 'users/:userId', element: <UserDetailPage /> },
          { path: 'partners', element: <PartnersPage /> },
          { path: 'fees', element: <FeesPage /> },
          { path: 'wallet', element: <WalletPage /> },
          { path: 'compliance', element: <CompliancePage /> },
          { path: 'staff', element: <StaffPage /> },
          { path: 'audit', element: <AuditPage /> },
        ],
      },
    ],
  },
]);
