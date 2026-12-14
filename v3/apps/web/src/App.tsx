import { lazy, Suspense, type ReactNode } from "react";
import { Route, Routes } from "react-router-dom";
import { LoadingQuip } from "@/components/LoadingQuip";
import { EditionProvider } from "@/editions/EditionContext";
import { AuthGuard } from "@/routes/AuthGuard";
import { RoleGuard } from "@/routes/RoleGuard";

const AuthenticatedLayout = lazy(() =>
  import("@/app/AuthenticatedLayout").then((module) => ({
    default: module.AuthenticatedLayout,
  }))
);
const WorkOrderPage = lazy(() => import('@/components/WorkOrderDesk').then(module => ({ default: module.WorkOrderPage })));

const LoginPage = lazy(() =>
  import("@/routes/LoginPage").then((module) => ({ default: module.LoginPage }))
);
const SetPasswordPage = lazy(() =>
  import("@/routes/SetPasswordPage").then((module) => ({ default: module.SetPasswordPage }))
);
const DashboardPage = lazy(() =>
  import("@/routes/DashboardPage").then((module) => ({ default: module.DashboardPage }))
);
const NewChecklistPage = lazy(() =>
  import("@/routes/NewChecklistPage").then((module) => ({ default: module.NewChecklistPage }))
);
const ActiveInspectionsPage = lazy(() =>
  import("@/routes/ActiveInspectionsPage").then((module) => ({
    default: module.ActiveInspectionsPage,
  }))
);
const InspectionPage = lazy(() =>
  import("@/routes/InspectionPage").then((module) => ({ default: module.InspectionPage }))
);
const HistoryPage = lazy(() =>
  import("@/routes/HistoryPage").then((module) => ({ default: module.HistoryPage }))
);
const AdminPage = lazy(() =>
  import("@/routes/AdminPage").then((module) => ({ default: module.AdminPage }))
);
const AdminCopilotPage = lazy(() =>
  import("@/routes/AdminCopilotPage").then((module) => ({ default: module.AdminCopilotPage }))
);
const AdminPropertiesPage = lazy(() =>
  import("@/routes/AdminPropertiesPage").then((module) => ({
    default: module.AdminPropertiesPage,
  }))
);
const AdminSchedulePage = lazy(() =>
  import("@/routes/AdminSchedulePage").then((module) => ({ default: module.AdminSchedulePage }))
);
const AdminTemplatesPage = lazy(() =>
  import("@/routes/AdminTemplatesPage").then((module) => ({ default: module.AdminTemplatesPage }))
);
const FinancePage = lazy(() =>
  import("@/routes/FinancePage").then((module) => ({ default: module.FinancePage }))
);
const InvoicesPage = lazy(() =>
  import("@/routes/InvoicesPage").then((module) => ({ default: module.InvoicesPage }))
);
const InvoiceEditorPage = lazy(() =>
  import("@/routes/InvoiceEditorPage").then((module) => ({ default: module.InvoiceEditorPage }))
);
const InvoicePrintPage = lazy(() =>
  import("@/routes/InvoicePrintPage").then((module) => ({ default: module.InvoicePrintPage }))
);
const PayPage = lazy(() =>
  import("@/routes/PayPage").then((module) => ({ default: module.PayPage }))
);
const PayStubPrintPage = lazy(() =>
  import("@/routes/PayStubPrintPage").then((module) => ({ default: module.PayStubPrintPage }))
);
const AdminPayStubPrintPage = lazy(() =>
  import("@/routes/AdminPayStubPrintPage").then((module) => ({
    default: module.AdminPayStubPrintPage,
  }))
);
const MySchedulePage = lazy(() =>
  import("@/routes/MySchedulePage").then((module) => ({ default: module.MySchedulePage }))
);
const SharedProofReportPage = lazy(() =>
  import("@/routes/SharedProofReportPage").then((module) => ({
    default: module.SharedProofReportPage,
  }))
);
const NotFoundPage = lazy(() =>
  import("@/routes/NotFoundPage").then((module) => ({ default: module.NotFoundPage }))
);

function RouteLoading() {
  return (
    <div className="space-y-4 animate-fade-in">
      <LoadingQuip />
      <div className="grid gap-3 md:grid-cols-3">
        <div className="skeleton h-20 rounded-2xl" />
        <div className="skeleton h-20 rounded-2xl" />
        <div className="skeleton h-20 rounded-2xl" />
      </div>
      <div className="skeleton h-40 rounded-2xl" />
      <div className="skeleton h-24 rounded-2xl" />
    </div>
  );
}

function withSuspense(element: ReactNode) {
  return <Suspense fallback={<RouteLoading />}>{element}</Suspense>;
}

export default function App() {
  return (
    <EditionProvider>
      <Routes>
        <Route path="/login" element={withSuspense(<LoginPage />)} />
        <Route path="/set-password" element={withSuspense(<SetPasswordPage />)} />
        {/* Public client proof report: no sign-in, so it stays outside AuthGuard.
            Its own skeleton replaces the staff loading quips. */}
        <Route
          path="/r/:token"
          element={
            <Suspense fallback={null}>
              <SharedProofReportPage />
            </Suspense>
          }
        />
        <Route
          path="/invoices/:invoiceId/print"
          element={
            <AuthGuard>
              <RoleGuard role="ADMIN">{withSuspense(<InvoicePrintPage />)}</RoleGuard>
            </AuthGuard>
          }
        />
        <Route
          path="/pay/:periodType/:periodStart"
          element={
            <AuthGuard>
              <RoleGuard role={["CLEANER", "INSPECTOR"]}>
                {withSuspense(<PayStubPrintPage />)}
              </RoleGuard>
            </AuthGuard>
          }
        />
        <Route
          path="/finance/pay-stub/:workerId/:periodStart/:periodType?"
          element={
            <AuthGuard>
              <RoleGuard role="ADMIN">{withSuspense(<AdminPayStubPrintPage />)}</RoleGuard>
            </AuthGuard>
          }
        />

        <Route
          element={
            <AuthGuard>{withSuspense(<AuthenticatedLayout />)}</AuthGuard>
          }
        >
          <Route index element={withSuspense(<DashboardPage />)} />
          <Route path="admin/inbox" element={<RoleGuard role="ADMIN">{withSuspense(<WorkOrderPage view="inbox" />)}</RoleGuard>} />
          <Route path="admin/review-changes" element={<RoleGuard role="ADMIN">{withSuspense(<WorkOrderPage view="history" />)}</RoleGuard>} />
          <Route path="checklists/new" element={withSuspense(<NewChecklistPage />)} />
          <Route path="checklists/active" element={withSuspense(<ActiveInspectionsPage />)} />
          <Route path="checklists/:inspectionId" element={withSuspense(<InspectionPage />)} />
          <Route path="history" element={withSuspense(<HistoryPage />)} />
          <Route path="my-schedule" element={withSuspense(<MySchedulePage />)} />
          <Route
            path="pay"
            element={
              <RoleGuard role={["CLEANER", "INSPECTOR"]}>
                {withSuspense(<PayPage />)}
              </RoleGuard>
            }
          />
          <Route
            path="schedule"
            element={
              <RoleGuard role="ADMIN">
                {withSuspense(<AdminSchedulePage />)}
              </RoleGuard>
            }
          />
          <Route
            path="admin"
            element={
              <RoleGuard role="ADMIN">
                {withSuspense(<AdminPage />)}
              </RoleGuard>
            }
          />
          <Route
            path="admin/copilot"
            element={
              <RoleGuard role="ADMIN">
                {withSuspense(<AdminCopilotPage />)}
              </RoleGuard>
            }
          />
          <Route
            path="admin/properties"
            element={
              <RoleGuard role="ADMIN">
                {withSuspense(<AdminPropertiesPage />)}
              </RoleGuard>
            }
          />
          <Route
            path="admin/templates"
            element={
              <RoleGuard role="ADMIN">
                {withSuspense(<AdminTemplatesPage />)}
              </RoleGuard>
            }
          />
          <Route
            path="finance"
            element={
              <RoleGuard role="ADMIN">
                {withSuspense(<FinancePage />)}
              </RoleGuard>
            }
          />
          <Route
            path="invoices"
            element={
              <RoleGuard role="ADMIN">
                {withSuspense(<InvoicesPage />)}
              </RoleGuard>
            }
          />
          <Route
            path="invoices/new"
            element={
              <RoleGuard role="ADMIN">
                {withSuspense(<InvoiceEditorPage />)}
              </RoleGuard>
            }
          />
          <Route
            path="invoices/:invoiceId"
            element={
              <RoleGuard role="ADMIN">
                {withSuspense(<InvoiceEditorPage />)}
              </RoleGuard>
            }
          />
        </Route>

        <Route path="*" element={withSuspense(<NotFoundPage />)} />
      </Routes>
    </EditionProvider>
  );
}
