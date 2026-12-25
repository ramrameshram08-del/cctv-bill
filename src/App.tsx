import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { Toaster } from 'sonner'
import { LoadingCard } from '@/components/common/StateFeedback'
import { AppShell } from '@/components/layout/AppShell'
import { AuthProvider, useAuth } from '@/lib/auth'
import { HomePage } from '@/pages/HomePage'
import { LoginPage } from '@/pages/LoginPage'
import { MorePage } from '@/pages/MorePage'

const CustomersPage = lazy(() => import('@/pages/customers/CustomersPage').then((m) => ({ default: m.CustomersPage })))
const ProductsPage = lazy(() => import('@/pages/products/ProductsPage').then((m) => ({ default: m.ProductsPage })))
const DocumentsListPage = lazy(() => import('@/pages/documents/DocumentsListPage').then((m) => ({ default: m.DocumentsListPage })))
const DocumentBuilderPage = lazy(() => import('@/pages/documents/DocumentBuilderPage').then((m) => ({ default: m.DocumentBuilderPage })))
const DocumentViewPage = lazy(() => import('@/pages/documents/DocumentViewPage').then((m) => ({ default: m.DocumentViewPage })))
const PurchasesPage = lazy(() => import('@/pages/inventory/PurchasesPage').then((m) => ({ default: m.PurchasesPage })))
const SerialsPage = lazy(() => import('@/pages/inventory/SerialsPage').then((m) => ({ default: m.SerialsPage })))
const JobsAmcPage = lazy(() => import('@/pages/ops/JobsAmcPage').then((m) => ({ default: m.JobsAmcPage })))
const ExpensesPage = lazy(() => import('@/pages/ops/ExpensesPage').then((m) => ({ default: m.ExpensesPage })))
const ReportsPage = lazy(() => import('@/pages/reports/ReportsPage').then((m) => ({ default: m.ReportsPage })))
const SettingsPage = lazy(() => import('@/pages/settings/SettingsPage').then((m) => ({ default: m.SettingsPage })))

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 60_000,
      gcTime: 300_000,
      refetchOnWindowFocus: true,
    },
  },
})

function Lazy({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<LoadingCard lines={5} />}>{children}</Suspense>
}

function AppRoutes() {
  const { isConfigured, loading, session, profile } = useAuth()

  if (loading) {
    return (
      <div className="mx-auto flex min-h-screen max-w-md items-center px-4">
        <div className="w-full"><LoadingCard lines={4} /></div>
      </div>
    )
  }

  if (!isConfigured || !session || !profile) {
    return (
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    )
  }

  return (
    <AppShell>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/bills" element={<Lazy><DocumentsListPage /></Lazy>} />
        <Route path="/bills/new" element={<Lazy><DocumentBuilderPage /></Lazy>} />
        <Route path="/bills/:id" element={<Lazy><DocumentViewPage /></Lazy>} />
        <Route path="/customers" element={<Lazy><CustomersPage /></Lazy>} />
        <Route path="/products" element={<Lazy><ProductsPage /></Lazy>} />
        <Route path="/purchases" element={<Lazy><PurchasesPage /></Lazy>} />
        <Route path="/serials" element={<Lazy><SerialsPage /></Lazy>} />
        <Route path="/jobs" element={<Lazy><JobsAmcPage /></Lazy>} />
        <Route path="/expenses" element={<Lazy><ExpensesPage /></Lazy>} />
        <Route path="/reports" element={<Lazy><ReportsPage /></Lazy>} />
        <Route path="/settings" element={<Lazy><SettingsPage /></Lazy>} />
        <Route path="/more" element={<MorePage />} />
        <Route path="/login" element={<Navigate to="/" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AppShell>
  )
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
          <AppRoutes />
          <Toaster position="top-center" richColors closeButton />
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  )
}
