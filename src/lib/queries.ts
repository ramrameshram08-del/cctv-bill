import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { extractFunctionError, requireSupabase } from './supabase'
import type {
  AuditLogRow,
  BusinessSettings,
  DocType,
  DocumentSequence,
  HsnSacCode,
  IndianState,
  StorageUsageSummary,
  UserProfile,
} from './types'

export const queryKeys = {
  states: ['indian_states'] as const,
  businessSettings: ['business_settings'] as const,
  hsnSac: ['hsn_sac_codes'] as const,
  sequences: ['document_sequences'] as const,
  staff: ['user_profiles'] as const,
  auditLogs: (entityFilter: string) => ['audit_logs', entityFilter] as const,
  storageUsage: ['storage_usage'] as const,
  signedUrl: (bucket: string, path: string) => ['signed_url', bucket, path] as const,
}

export function useIndianStates(enabled = true) {
  return useQuery({
    queryKey: queryKeys.states,
    enabled,
    staleTime: 1000 * 60 * 60 * 24,
    queryFn: async (): Promise<IndianState[]> => {
      const { data, error } = await requireSupabase()
        .from('indian_states')
        .select('code, name, is_ut_without_legislature, is_active')
        .eq('is_active', true)
        .order('name')
      if (error) throw error
      return data as IndianState[]
    },
  })
}

export function useBusinessSettings(enabled = true) {
  return useQuery({
    queryKey: queryKeys.businessSettings,
    enabled,
    queryFn: async (): Promise<BusinessSettings> => {
      const { data, error } = await requireSupabase()
        .from('business_settings')
        .select('*')
        .eq('id', 1)
        .single()
      if (error) throw error
      return data as BusinessSettings
    },
  })
}

export function useUpdateBusinessSettings() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (patch: Partial<BusinessSettings>) => {
      const { data, error } = await requireSupabase()
        .from('business_settings')
        .update(patch)
        .eq('id', 1)
        .select('*')
        .single()
      if (error) throw error
      return data as BusinessSettings
    },
    onSuccess: (updated) => {
      qc.setQueryData(queryKeys.businessSettings, updated)
      void qc.invalidateQueries({ queryKey: ['audit_logs'] })
    },
  })
}

export function useSignedAssetUrl(bucket: string, path: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.signedUrl(bucket, path ?? ''),
    enabled: Boolean(path),
    staleTime: 1000 * 60 * 20,
    queryFn: async (): Promise<string | null> => {
      if (!path) return null
      const { data, error } = await requireSupabase().storage.from(bucket).createSignedUrl(path, 3600)
      if (error) throw error
      return data.signedUrl
    },
  })
}

export function useDocumentSequences(enabled = true) {
  return useQuery({
    queryKey: queryKeys.sequences,
    enabled,
    queryFn: async (): Promise<DocumentSequence[]> => {
      const { data, error } = await requireSupabase()
        .from('document_sequences')
        .select('*')
        .order('fy_code', { ascending: false })
        .order('doc_type')
      if (error) throw error
      return data as DocumentSequence[]
    },
  })
}

export function useUpsertDocumentSequence() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (seq: {
      doc_type: DocType
      fy_code: string
      prefix: string
      separator: '/' | '-'
      pad_width: number
      next_no: number
    }) => {
      const { data, error } = await requireSupabase()
        .from('document_sequences')
        .upsert(seq, { onConflict: 'doc_type,fy_code' })
        .select('*')
        .single()
      if (error) throw error
      return data as DocumentSequence
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.sequences })
      void qc.invalidateQueries({ queryKey: ['audit_logs'] })
    },
  })
}

export function useHsnSacCodes(enabled = true) {
  return useQuery({
    queryKey: queryKeys.hsnSac,
    enabled,
    queryFn: async (): Promise<HsnSacCode[]> => {
      const { data, error } = await requireSupabase()
        .from('hsn_sac_codes')
        .select('*')
        .order('kind')
        .order('code')
      if (error) throw error
      return data as HsnSacCode[]
    },
  })
}

export function useSaveHsnSacCode() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (payload: {
      id?: string
      code: string
      kind: 'hsn' | 'sac'
      category: string
      description: string
      default_gst_rate: string
      needs_ca_confirmation: boolean
      note?: string
    }) => {
      const sb = requireSupabase()
      if (payload.id) {
        const { id, ...rest } = payload
        const { data, error } = await sb
          .from('hsn_sac_codes')
          .update(rest)
          .eq('id', id)
          .select('*')
          .single()
        if (error) throw error
        return data as HsnSacCode
      }
      const { data, error } = await sb
        .from('hsn_sac_codes')
        .insert(payload)
        .select('*')
        .single()
      if (error) throw error
      return data as HsnSacCode
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.hsnSac })
      void qc.invalidateQueries({ queryKey: ['audit_logs'] })
    },
  })
}

export function useDeleteHsnSacCode() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await requireSupabase().from('hsn_sac_codes').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.hsnSac })
    },
  })
}

export function useStaffList(enabled = true) {
  return useQuery({
    queryKey: queryKeys.staff,
    enabled,
    queryFn: async (): Promise<UserProfile[]> => {
      const { data, error } = await requireSupabase()
        .from('user_profiles')
        .select('*')
        .order('role')
        .order('full_name')
      if (error) throw error
      return data as UserProfile[]
    },
  })
}

export function useManageStaff() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (body: Record<string, unknown>) => {
      const { data, error } = await requireSupabase().functions.invoke('manage-staff', { body })
      if (error || (data && typeof data === 'object' && 'error' in data && data.error)) {
        throw new Error(await extractFunctionError(error, data))
      }
      return data
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.staff })
      void qc.invalidateQueries({ queryKey: ['audit_logs'] })
    },
  })
}

export function useAuditLogs(entityFilter: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.auditLogs(entityFilter),
    enabled,
    queryFn: async (): Promise<AuditLogRow[]> => {
      let query = requireSupabase()
        .from('audit_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(100)
      if (entityFilter !== 'all') {
        query = query.eq('entity_table', entityFilter)
      }
      const { data, error } = await query
      if (error) throw error
      return data as AuditLogRow[]
    },
  })
}

export function useStorageUsage(enabled = true) {
  return useQuery({
    queryKey: queryKeys.storageUsage,
    enabled,
    staleTime: 1000 * 60 * 5,
    queryFn: async (): Promise<StorageUsageSummary> => {
      const { data, error } = await requireSupabase().rpc('get_storage_usage_summary')
      if (error) throw error
      return data as StorageUsageSummary
    },
  })
}
