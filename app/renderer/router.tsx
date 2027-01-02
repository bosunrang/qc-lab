import { lazy, Suspense, useEffect, type ReactElement } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { createHashRouter, RouterProvider, Routes, Route, Navigate, useRouteError } from 'react-router-dom';
import { DashboardPage } from './pages/DashboardPage';
import { LoginPage } from './pages/LoginPage';
import { ChangePasswordPage } from './pages/ChangePasswordPage';
import { AppShell } from './components/AppShell';
import { EqaLoginReminder } from './components/EqaLoginReminder';
import { PageHeader } from './components/PageHeader';
import { SessionLock } from './components/SessionLock';
import { useAuthStore } from './store/auth-store';
import type { PublicUser } from '../shared/qc-api';
import { PAGE_DEFS, firstAccessPath, openPageIds } from './lib/permissions';

// Đăng nhập và Tổng quan sẵn sàng ngay. Mỗi phân hệ còn lại chỉ nạp khi mở lần đầu.
const ManagePage = lazy(() => import('./pages/ManagePage').then(module => ({ default: module.ManagePage })));
const EntryPage = lazy(() => import('./pages/EntryPage').then(module => ({ default: module.EntryPage })));
const WestgardPage = lazy(() => import('./pages/WestgardPage').then(module => ({ default: module.WestgardPage })));
const SigmaPage = lazy(() => import('./pages/SigmaPage').then(module => ({ default: module.SigmaPage })));
const ActionsPage = lazy(() => import('./pages/ActionsPage').then(module => ({ default: module.ActionsPage })));
const ReagentPage = lazy(() => import('./pages/ReagentPage').then(module => ({ default: module.ReagentPage })));
const EqaPage = lazy(() => import('./pages/EqaPage').then(module => ({ default: module.EqaPage })));
const UsersPage = lazy(() => import('./pages/UsersPage').then(module => ({ default: module.UsersPage })));
const InventoryPage = lazy(() => import('./pages/InventoryPage').then(module => ({ default: module.InventoryPage })));
const InstrumentEventsPage = lazy(() => import('./pages/InstrumentEventsPage').then(module => ({ default: module.InstrumentEventsPage })));
const AuditPage = lazy(() => import('./pages/AuditPage').then(module => ({ default: module.AuditPage })));
const SettingsPage = lazy(() => import('./pages/SettingsPage').then(module => ({ default: module.SettingsPage })));
const ReportPage = lazy(() => import('./pages/ReportPage').then(module => ({ default: module.ReportPage })));

// Trang nào ứng với id nào — id/route/nhãn/vai trò đọc từ PAGE_DEFS
// (lib/permissions.ts), file này chỉ ghép id → component. Thiếu 1 id ở đây
// mà PAGE_DEFS có sẽ bị TypeScript bắt ngay (Record<string, ...> đủ chặt vì
// truy cập bên dưới luôn theo def.id đã có trong bảng).
const PAGE_ELEMENTS: Record<string, ReactElement> = {
  dash: <DashboardPage />,
  entry: <EntryPage />,
  westgard: <WestgardPage />,
  sigma: <SigmaPage />,
  events: <InstrumentEventsPage />,
  inventory: <InventoryPage />,
  reagent: <ReagentPage />,
  eqa: <EqaPage />,
  actions: <ActionsPage />,
  report: <ReportPage />,
  manage: <ManagePage />,
  users: <UsersPage />,
  audit: <AuditPage />,
  settings: <SettingsPage />,
};

// HashRouter — ứng dụng đóng gói thành `file://` trong Electron nên không có
// server để phục vụ route dạng path thật. Mọi route con nằm trong `AppShell`
// (sidebar, topbar và `Outlet`) để dùng chung khung điều hướng.
//
// riêng, nên gõ thẳng `#/manage`/`#/audit`/`#/settings` vào URL là vào được
// trang admin với vai trò KTV hoặc chỉ-xem (sidebar ẩn mục đó nhưng route
// vẫn mở). Không có quyền thì điều hướng về trang đầu tiên vai trò đó vào
// được, không hiện trang trắng.
// Dùng lịch sử hash có hỗ trợ useBlocker để bảo vệ cả thao tác quay lại của trình duyệt.
function RouteError(): never { throw useRouteError(); }
const router = createHashRouter([{ path: '*', element: <SessionRoutes />, errorElement: <RouteError /> }]);

export function AppRouter() {
  return <RouterProvider router={router} />;
}

function SessionRoutes() {
  const { status, user, init, signedInHere } = useAuthStore(useShallow((s) => ({ status: s.status, user: s.user, init: s.init, signedInHere: s.signedInHere })));

  useEffect(() => { init(); }, [init]);

  // Trên Electron, IPC xác nhận phiên diễn ra ngay sau lần render đầu. Hiện
  // form đăng nhập ngay trong lúc đó để không chớp dòng "Đang tải…" thô giữa
  // màn hình trước khi form đăng nhập hoàn chỉnh xuất hiện.
  if (status === 'checking') return <LoginPage />;
  if (status !== 'logged-in') return <LoginPage />;
  return <SessionLock><SignedInRoutes user={user} signedInHere={signedInHere} /></SessionLock>;
}

function SignedInRoutes({ user, signedInHere }: { user: PublicUser | null; signedInHere: boolean }) {
  // Main chặn mọi thao tác khác tới khi đổi mật khẩu xong (GV5).
  if (user?.mustChangePassword) return <ChangePasswordPage />;
  const pageIds = openPageIds(user);
  const firstPath = firstAccessPath(user, pageIds);
  if (!firstPath) return <PageHeader title="Tài khoản chưa có thẻ được phép dùng" subtitle="Vui lòng liên hệ quản trị viên để cấp quyền." />;

  return (
    <>
      <Routes>
        <Route element={<AppShell />}>
          {PAGE_DEFS.map((def) => (
            <Route
              key={def.id}
              path={def.path}
              element={pageIds.includes(def.id) ? <Suspense fallback={<PageHeader title={def.label} subtitle="Đang mở trang…" />}>{PAGE_ELEMENTS[def.id]}</Suspense> : <Navigate to={firstPath} replace />}
            />
          ))}
          <Route path="*" element={<Navigate to={firstPath} replace />} />
        </Route>
      </Routes>
      {signedInHere && user && pageIds.includes('eqa') && <EqaLoginReminder key={user.id} user={user} />}
    </>
  );
}

