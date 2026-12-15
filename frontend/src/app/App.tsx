import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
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
              <Route index element={<HomePage />} />
              <Route path="pos" element={<PosPage />} />
              <Route path="products" element={<ProductsPage />} />
              <Route path="images" element={<ImagesPage />} />
              <Route path="stock" element={<StockPage />} />
              <Route path="warehouse" element={<WarehousePage />} />
              <Route path="invoices" element={<InvoicesPage />} />
              <Route path="customers" element={<CustomersPage />} />
              <Route path="branches" element={<BranchesPage />} />
              <Route path="purchases" element={<PurchasesPage />} />
              <Route path="transfers" element={<TransfersPage />} />
              <Route path="reports" element={<ReportsPage />} />
              <Route path="books" element={<BooksPage />} />
              <Route path="staff" element={<StaffPage />} />
              <Route path="invoices/:id" element={<InvoiceDetailPage />} />
              <Route path="search" element={<SearchPage />} />
              <Route path="quotes" element={<QuotePage />} />
              <Route path="orders" element={<OrderPage />} />
              <Route path="suppliers" element={<SuppliersPage />} />
              <Route path="supplier-returns" element={<SupplierReturnPage />} />
              <Route path="labels" element={<LabelsPage />} />
              <Route path="categories" element={<CatalogPage />} />
              <Route path="crm" element={<CrmPage />} />
              <Route path="accounts" element={<BooksDeskPage />} />
              <Route path="statements" element={<ReportsDeskPage />} />
              <Route path="people" element={<PeoplePage />} />
              <Route path="office" element={<OfficePage />} />
              <Route path="settings" element={<SettingsPage />} />
              <Route path="promos" element={<RecordsPage kind="promo" title="Promo codes" subtitle="Create a code and use it at the counter. The amount field is the percent off." />} />
              <Route path="registers" element={<RecordsPage kind="shift" title="Registers" subtitle="Open a shift with the opening cash, then close it when the counter is counted." amountLabel="Opening cash ₹" />} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
}
