import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { cacheMaster, readCachedMaster } from './offline-cache'
import { requireSupabase, supabase } from './supabase'
import type {
  AmcContract,
  AmcVisit,
  ComplaintTicket,
  Customer,
  CustomerSite,
  DashboardSummary,
  DocumentLineRecord,
  DocumentRecord,
  ExpenseRecord,
  InstallationJob,
  OwnerProfitSummary,
  PaymentRecord,
  Product,
  ProductCost,
  ProductKitItem,
  PurchaseRecord,
  SerialNumberRecord,
  Supplier,
} from './domain-types'

export const dk = {
  customers: ['customers'] as const,
  customerSites: (customerId?: string) => ['customer_sites', customerId ?? 'all'] as const,
  suppliers: ['suppliers'] as const,
  products: ['products'] as const,
  productCosts: ['product_costs'] as const,
  kitItems: ['product_kit_items'] as const,
  documents: (docType?: string) => ['documents', docType ?? 'all'] as const,
  documentDetail: (id: string) => ['document_detail', id] as const,
  payments: ['payments'] as const,
  purchases: ['purchases'] as const,
  serials: ['serial_numbers'] as const,
  jobs: ['installation_jobs'] as const,
  amcs: ['amc_contracts'] as const,
  amcVisits: ['amc_visits'] as const,
  tickets: ['complaint_tickets'] as const,
  expenses: ['expenses'] as const,
  dashboard: ['dashboard_summary'] as const,
  profit: (from: string, to: string) => ['profit_summary', from, to] as const,
}

/** Subscribes to Supabase Realtime changes across laptop & phones without refresh. */
export function useRealtimeSync(enabled: boolean) {
  const qc = useQueryClient()
  useEffect(() => {
    if (!enabled || !supabase) return
    const client = supabase
    const channel = client
      .channel('app-live-sync')
      .on('postgres_changes', { event: '*', schema: 'public' }, (payload) => {
        const table = payload.table
        if (table === 'customers' || table === 'customer_sites') {
          void qc.invalidateQueries({ queryKey: dk.customers })
          void qc.invalidateQueries({ queryKey: ['customer_sites'] })
        } else if (table === 'products' || table === 'product_kit_items' || table === 'product_costs') {
          void qc.invalidateQueries({ queryKey: dk.products })
          void qc.invalidateQueries({ queryKey: dk.productCosts })
          void qc.invalidateQueries({ queryKey: dk.kitItems })
        } else if (table === 'documents' || table === 'document_lines') {
          void qc.invalidateQueries({ queryKey: ['documents'] })
          void qc.invalidateQueries({ queryKey: ['document_detail'] })
          void qc.invalidateQueries({ queryKey: dk.dashboard })
        } else if (table === 'payments' || table === 'payment_allocations') {
          void qc.invalidateQueries({ queryKey: dk.payments })
          void qc.invalidateQueries({ queryKey: ['documents'] })
          void qc.invalidateQueries({ queryKey: dk.dashboard })
        } else if (table === 'serial_numbers' || table === 'purchases') {
          void qc.invalidateQueries({ queryKey: dk.serials })
          void qc.invalidateQueries({ queryKey: dk.purchases })
          void qc.invalidateQueries({ queryKey: dk.products })
        } else if (table === 'installation_jobs' || table === 'amc_contracts' || table === 'amc_visits' || table === 'complaint_tickets') {
          void qc.invalidateQueries({ queryKey: dk.jobs })
          void qc.invalidateQueries({ queryKey: dk.amcs })
          void qc.invalidateQueries({ queryKey: dk.amcVisits })
          void qc.invalidateQueries({ queryKey: dk.tickets })
          void qc.invalidateQueries({ queryKey: dk.dashboard })
        } else if (table === 'expenses') {
          void qc.invalidateQueries({ queryKey: dk.expenses })
          void qc.invalidateQueries({ queryKey: ['profit_summary'] })
        }
      })
      .subscribe()
    return () => {
      void client.removeChannel(channel)
    }
  }, [enabled, qc])
}

export function useCustomers(enabled = true) {
  return useQuery({
    queryKey: dk.customers,
    enabled,
    queryFn: async (): Promise<Customer[]> => {
      try {
        const { data, error } = await requireSupabase().from('customers').select('*').order('name')
        if (error) throw error
        void cacheMaster('customers', data)
        return data as Customer[]
      } catch (err) {
        const cached = await readCachedMaster<Customer[]>('customers')
        if (cached && !navigator.onLine) return cached
        throw err
      }
    },
  })
}

export function useCustomerSites(customerId?: string, enabled = true) {
  return useQuery({
    queryKey: dk.customerSites(customerId),
    enabled,
    queryFn: async (): Promise<CustomerSite[]> => {
      let q = requireSupabase().from('customer_sites').select('*').order('site_name')
      if (customerId) q = q.eq('customer_id', customerId)
      const { data, error } = await q
      if (error) throw error
      if (!customerId) void cacheMaster('customer_sites', data)
      return data as CustomerSite[]
    },
  })
}

export function useProducts(enabled = true) {
  return useQuery({
    queryKey: dk.products,
    enabled,
    queryFn: async (): Promise<Product[]> => {
      try {
        const { data, error } = await requireSupabase().from('products').select('*').order('name')
        if (error) throw error
        void cacheMaster('products', data)
        return data as Product[]
      } catch (err) {
        const cached = await readCachedMaster<Product[]>('products')
        if (cached && !navigator.onLine) return cached
        throw err
      }
    },
  })
}

export function useProductCosts(isOwner: boolean) {
  return useQuery({
    queryKey: dk.productCosts,
    enabled: isOwner,
    queryFn: async (): Promise<ProductCost[]> => {
      const { data, error } = await requireSupabase().from('product_costs').select('product_id, purchase_price, purchase_includes_tax')
      if (error) throw error
      return data as ProductCost[]
    },
  })
}

export function useKitItems(enabled = true) {
  return useQuery({
    queryKey: dk.kitItems,
    enabled,
    queryFn: async (): Promise<ProductKitItem[]> => {
      const { data, error } = await requireSupabase().from('product_kit_items').select('*')
      if (error) throw error
      return data as ProductKitItem[]
    },
  })
}

export function useSuppliers(isOwner: boolean) {
  return useQuery({
    queryKey: dk.suppliers,
    enabled: isOwner,
    queryFn: async (): Promise<Supplier[]> => {
      const { data, error } = await requireSupabase().from('suppliers').select('*').order('name')
      if (error) throw error
      return data as Supplier[]
    },
  })
}

export function useDocuments(docType?: string, enabled = true) {
  return useQuery({
    queryKey: dk.documents(docType),
    enabled,
    queryFn: async (): Promise<DocumentRecord[]> => {
      let q = requireSupabase()
        .from('documents')
        .select('*')
        .order('doc_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(300)
      if (docType && docType !== 'all') q = q.eq('doc_type', docType)
      const { data, error } = await q
      if (error) throw error
      return data as DocumentRecord[]
    },
  })
}

export function useDocumentDetail(id: string | undefined) {
  return useQuery({
    queryKey: dk.documentDetail(id ?? ''),
    enabled: Boolean(id),
    queryFn: async (): Promise<{ doc: DocumentRecord; lines: DocumentLineRecord[] }> => {
      const sb = requireSupabase()
      const [dRes, lRes] = await Promise.all([
        sb.from('documents').select('*').eq('id', id!).single(),
        sb.from('document_lines').select('*').eq('document_id', id!).order('line_no'),
      ])
      if (dRes.error) throw dRes.error
      if (lRes.error) throw lRes.error
      return { doc: dRes.data as DocumentRecord, lines: lRes.data as DocumentLineRecord[] }
    },
  })
}

export function usePayments(enabled = true) {
  return useQuery({
    queryKey: dk.payments,
    enabled,
    queryFn: async (): Promise<PaymentRecord[]> => {
      const { data, error } = await requireSupabase()
        .from('payments')
        .select('*')
        .order('payment_date', { ascending: false })
        .limit(300)
      if (error) throw error
      return data as PaymentRecord[]
    },
  })
}

export function usePurchases(isOwner: boolean) {
  return useQuery({
    queryKey: dk.purchases,
    enabled: isOwner,
    queryFn: async (): Promise<PurchaseRecord[]> => {
      const { data, error } = await requireSupabase()
        .from('purchases')
        .select('*')
        .order('bill_date', { ascending: false })
        .limit(300)
      if (error) throw error
      return data as PurchaseRecord[]
    },
  })
}

export function useSerialNumbers(enabled = true) {
  return useQuery({
    queryKey: dk.serials,
    enabled,
    queryFn: async (): Promise<SerialNumberRecord[]> => {
      const { data, error } = await requireSupabase()
        .from('serial_numbers')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(500)
      if (error) throw error
      return data as SerialNumberRecord[]
    },
  })
}

export function useInstallationJobs(enabled = true) {
  return useQuery({
    queryKey: dk.jobs,
    enabled,
    queryFn: async (): Promise<InstallationJob[]> => {
      const { data, error } = await requireSupabase()
        .from('installation_jobs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(200)
      if (error) throw error
      return data as InstallationJob[]
    },
  })
}

export function useAmcContracts(enabled = true) {
  return useQuery({
    queryKey: dk.amcs,
    enabled,
    queryFn: async (): Promise<AmcContract[]> => {
      const { data, error } = await requireSupabase()
        .from('amc_contracts')
        .select('*')
        .order('end_date', { ascending: true })
        .limit(200)
      if (error) throw error
      return data as AmcContract[]
    },
  })
}

export function useAmcVisits(enabled = true) {
  return useQuery({
    queryKey: dk.amcVisits,
    enabled,
    queryFn: async (): Promise<AmcVisit[]> => {
      const { data, error } = await requireSupabase()
        .from('amc_visits')
        .select('*')
        .order('scheduled_date', { ascending: true })
        .limit(300)
      if (error) throw error
      return data as AmcVisit[]
    },
  })
}

export function useComplaintTickets(enabled = true) {
  return useQuery({
    queryKey: dk.tickets,
    enabled,
    queryFn: async (): Promise<ComplaintTicket[]> => {
      const { data, error } = await requireSupabase()
        .from('complaint_tickets')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(200)
      if (error) throw error
      return data as ComplaintTicket[]
    },
  })
}

export function useExpenses(isOwner: boolean) {
  return useQuery({
    queryKey: dk.expenses,
    enabled: isOwner,
    queryFn: async (): Promise<ExpenseRecord[]> => {
      const { data, error } = await requireSupabase()
        .from('expenses')
        .select('*')
        .order('expense_date', { ascending: false })
        .limit(300)
      if (error) throw error
      return data as ExpenseRecord[]
    },
  })
}

export function useDashboardSummary(enabled = true) {
  return useQuery({
    queryKey: dk.dashboard,
    enabled,
    queryFn: async (): Promise<DashboardSummary> => {
      const { data, error } = await requireSupabase().rpc('get_dashboard_summary')
      if (error) throw error
      return data as DashboardSummary
    },
  })
}

export function useOwnerProfitSummary(from: string, to: string, isOwner: boolean) {
  return useQuery({
    queryKey: dk.profit(from, to),
    enabled: isOwner && Boolean(from) && Boolean(to),
    queryFn: async (): Promise<OwnerProfitSummary> => {
      const { data, error } = await requireSupabase().rpc('get_owner_profit_summary', {
        p_from: from,
        p_to: to,
      })
      if (error) throw error
      return data as OwnerProfitSummary
    },
  })
}
