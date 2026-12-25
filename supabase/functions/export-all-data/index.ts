// Supabase Edge Function: export-all-data (Owner only)
// Returns a full JSON backup of all database tables (excluding Auth password hashes).
import { createClient } from '@supabase/supabase-js'

const ALLOWED_ORIGINS = (Deno.env.get('ALLOWED_ORIGINS') ?? 'http://localhost:5173')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)

const TABLES = [
  'indian_states',
  'hsn_sac_codes',
  'business_settings',
  'user_profiles',
  'document_sequences',
  'customers',
  'customer_sites',
  'suppliers',
  'products',
  'product_costs',
  'product_kit_items',
  'documents',
  'document_lines',
  'payments',
  'payment_allocations',
  'purchases',
  'purchase_lines',
  'stock_adjustments',
  'serial_numbers',
  'stock_movements',
  'installation_jobs',
  'job_photos',
  'amc_contracts',
  'amc_visits',
  'complaint_tickets',
  'expenses',
  'audit_logs',
]

function corsHeaders(req: Request): HeadersInit {
  const origin = req.headers.get('origin') ?? ''
  const allow = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0] ?? ''
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) })
  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(JSON.stringify({ error: 'Server configuration missing' }), { status: 500, headers: corsHeaders(req) })
  }

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
  if (!token) {
    return new Response(JSON.stringify({ error: 'Missing authorization token' }), { status: 401, headers: corsHeaders(req) })
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const { data: userData } = await admin.auth.getUser(token)
  if (!userData.user) {
    return new Response(JSON.stringify({ error: 'Invalid session' }), { status: 401, headers: corsHeaders(req) })
  }
  const { data: profile } = await admin
    .from('user_profiles')
    .select('role, is_active')
    .eq('id', userData.user.id)
    .single()
  if (!profile?.is_active || profile.role !== 'owner') {
    return new Response(JSON.stringify({ error: 'Owner access required' }), { status: 403, headers: corsHeaders(req) })
  }

  const dump: Record<string, unknown> = {
    exported_at: new Date().toISOString(),
    schema_version: '2026-12-25',
    tables: {},
  }
  const tablesOut: Record<string, unknown[]> = {}
  for (const table of TABLES) {
    const { data, error } = await admin.from(table).select('*')
    if (error) {
      return new Response(JSON.stringify({ error: `Failed exporting ${table}: ${error.message}` }), {
        status: 500,
        headers: { ...corsHeaders(req), 'Content-Type': 'application/json' },
      })
    }
    tablesOut[table] = data ?? []
  }
  dump.tables = tablesOut

  await admin.from('audit_logs').insert({
    actor_id: userData.user.id,
    action: 'export_all_data',
    entity_table: 'system',
    entity_id: 'full_backup',
    reason: 'Owner downloaded full JSON data export',
  })

  return new Response(JSON.stringify(dump), {
    status: 200,
    headers: {
      ...corsHeaders(req),
      'Content-Type': 'application/json',
      'Content-Disposition': `attachment; filename="cctv-billing-backup-${new Date().toISOString().slice(0, 10)}.json"`,
    },
  })
})
