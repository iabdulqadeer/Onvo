import { createBrowserRouter } from 'react-router-dom';
import { HomePage } from './web/HomePage';
import { AdminLayout } from './admin/AdminLayout';
import { AdminLoginPage, AdminTwoFactorPage } from './admin/pages/AdminSignIn';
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

export const router = createBrowserRouter([
  { path: '/', element: <HomePage /> },
  { path: '/admin/login', element: <AdminLoginPage /> },
  { path: '/admin/2fa', element: <AdminTwoFactorPage /> },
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
]);
