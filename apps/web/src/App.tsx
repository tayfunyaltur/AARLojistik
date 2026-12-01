import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/layout/AppShell';
import { ProtectedRoute } from './components/layout/ProtectedRoute';
import { LoginPage } from './features/auth/LoginPage';
import { CustomerStatementPage } from './features/customers/CustomerStatementPage';
import { CustomersPage } from './features/customers/CustomersPage';
import { DashboardPage } from './features/dashboard/DashboardPage';
import { DriverLedgerPage } from './features/driver-ledger/DriverLedgerPage';
import { ExpensesPage } from './features/expenses/ExpensesPage';
import { FleetPage } from './features/fleet/FleetPage';
import { InvoicesPage } from './features/invoices/InvoicesPage';
import { GeneralReportPage } from './features/reports/GeneralReportPage';
import { VehicleEarningsPage } from './features/reports/VehicleEarningsPage';
import { RoutesPage } from './features/routes/RoutesPage';
import { TripsPage } from './features/trips/TripsPage';
import { UsersPage } from './features/users/UsersPage';

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage />} />

        <Route element={<ProtectedRoute />}>
          <Route element={<AppShell />}>
            <Route path="/" element={<DashboardPage />} />
            <Route path="/trips" element={<TripsPage />} />
            <Route path="/invoices" element={<InvoicesPage />} />
            <Route path="/customers" element={<CustomersPage />} />
            <Route path="/customers/:id/statement" element={<CustomerStatementPage />} />
            <Route path="/routes" element={<RoutesPage />} />
            <Route path="/fleet" element={<FleetPage />} />
            <Route path="/expenses" element={<ExpensesPage />} />
            <Route path="/driver-ledger" element={<DriverLedgerPage />} />
            <Route path="/reports" element={<Navigate to="/reports/vehicles" replace />} />
            <Route path="/reports/vehicles" element={<VehicleEarningsPage />} />
            <Route path="/reports/general" element={<GeneralReportPage />} />
            <Route
              path="/users"
              element={
                <ProtectedRoute allowedRoles={['SUPER_ADMIN', 'ADMIN']}>
                  <UsersPage />
                </ProtectedRoute>
              }
            />
          </Route>
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
