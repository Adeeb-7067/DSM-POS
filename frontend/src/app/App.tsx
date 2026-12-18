import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom';
import { appRoutes, canSeeNavItem, navItemForPath } from '../lib/deskNav';
import { LoginPage } from '../features/auth/LoginPage';
import { BranchesPage } from '../features/branches/BranchesPage';
import { ImagesPage } from '../features/media/ImagesPage';
import { CustomersPage } from '../features/customers/CustomersPage';
import { HomePage } from '../features/home/HomePage';
import { PosPage } from '../features/pos/PosPage';
import { ProductsPage } from '../features/products/ProductsPage';
import { InvoicesPage } from '../features/sales/InvoicesPage';
import { StockPage } from '../features/stock/StockPage';
import { BooksPage, InvoiceDetailPage, PurchasesPage, ReportsPage, SearchPage, StaffPage, TransfersPage } from '../features/ops/WorkPages';
import { WarehousePage } from '../features/ops/WarehousePage';
import { BooksDeskPage, CatalogPage, CrmPage, LabelsPage, OfficePage, OrderPage, PeoplePage, QuotePage, RecordsPage, ReportsDeskPage, SettingsPage, SupplierReturnPage, SuppliersPage } from '../features/desk/DeskPages';
import { AuthProvider, useAuth } from './AuthContext';
import { Layout } from './Layout';

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1 } },
});

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, ready } = useAuth();
  if (!ready) {
    return (
      <div className="min-h-screen px-6 py-10">
        <div className="h-8 w-40 animate-pulse rounded bg-white" />
        <div className="mt-6 h-24 max-w-xl animate-pulse rounded-lg bg-white" />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  return children;
}

function Guest({ children }: { children: ReactNode }) {
  const { ready } = useAuth();
  if (!ready) return <div className="min-h-screen bg-paper" />;
  return children;
}

function NoAccess() {
  return (
    <div className="surface mx-auto max-w-lg px-6 py-12 text-center">
      <h1 className="text-lg font-semibold text-ink">You do not have access to this page</h1>
      <p className="mt-2 text-sm text-mute">Ask a manager if you need it.</p>
      <Link to="/" className="mt-4 inline-block text-sm font-semibold text-orangeDark">Back to the dashboard</Link>
    </div>
  );
}

function NotFound() {
  return (
    <div className="surface mx-auto max-w-lg px-6 py-12 text-center">
      <h1 className="text-lg font-semibold text-ink">Page not found</h1>
      <p className="mt-2 text-sm text-mute">This address does not match any page. Check the link or use the menu.</p>
      <Link to="/" className="mt-4 inline-block text-sm font-semibold text-orangeDark">Back to the dashboard</Link>
    </div>
  );
}

function PageGuard({ permissionPath, children }: { permissionPath: string; children: ReactNode }) {
  const { user } = useAuth();
  const item = navItemForPath(permissionPath);
  if (!item || !canSeeNavItem(user, item)) return <NoAccess />;
  return children;
}

const pages: Record<string, ReactNode> = {
  '': <HomePage />,
  pos: <PosPage />,
  products: <ProductsPage />,
  images: <ImagesPage />,
  stock: <StockPage />,
  warehouse: <WarehousePage />,
  invoices: <InvoicesPage />,
  'invoices/:id': <InvoiceDetailPage />,
  customers: <CustomersPage />,
  branches: <BranchesPage />,
  purchases: <PurchasesPage />,
  transfers: <TransfersPage />,
  reports: <ReportsPage />,
  books: <BooksPage />,
  staff: <StaffPage />,
  search: <SearchPage />,
  quotes: <QuotePage />,
  orders: <OrderPage />,
  suppliers: <SuppliersPage />,
  'supplier-returns': <SupplierReturnPage />,
  labels: <LabelsPage />,
  categories: <CatalogPage />,
  crm: <CrmPage />,
  accounts: <BooksDeskPage />,
  statements: <ReportsDeskPage />,
  people: <PeoplePage />,
  office: <OfficePage />,
  settings: <SettingsPage />,
  promos: <RecordsPage kind="promo" title="Promo codes" subtitle="Create a code and use it at the counter. The amount field is the percent off." />,
  registers: <RecordsPage kind="shift" title="Registers" subtitle="Open a shift with the opening cash, then close it when the counter is counted." amountLabel="Opening cash ₹" />,
};

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route
              path="/login"
              element={
                <Guest>
                  <LoginPage />
                </Guest>
              }
            />
            <Route
              path="/"
              element={
                <RequireAuth>
                  <Layout />
                </RequireAuth>
              }
            >
              {appRoutes.map((route) =>
                route.path === '' ? (
                  <Route key="index" index element={<PageGuard permissionPath={route.permissionPath}>{pages['']}</PageGuard>} />
                ) : (
                  <Route
                    key={route.path}
                    path={route.path}
                    element={<PageGuard permissionPath={route.permissionPath}>{pages[route.path]}</PageGuard>}
                  />
                ),
              )}
              <Route path="*" element={<NotFound />} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
}
