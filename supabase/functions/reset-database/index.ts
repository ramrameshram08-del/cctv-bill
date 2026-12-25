// Supabase Edge Function: reset-database (Owner only + Password Re-Verification)
// Re-authenticates the active owner's password against Supabase Auth before calling
// `reset_business_data_tx`. Never deletes user logins, states, HSN/SAC codes, or audit logs.

import { createClient } from '@supabase/supabase-js'

const ALLOWED_ORIGINS = (Deno.env.get('ALLOWED_ORIGINS') ?? 'http://localhost:5173')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)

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

function json(req: Request, status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), 'Content-Type': 'application/json' },
  })
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) })
  if (req.method !== 'POST') return json(req, 405, { error: 'Method not allowed' })

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? serviceRoleKey
  if (!supabaseUrl || !serviceRoleKey || !anonKey) {
    return json(req, 500, { error: 'Server configuration missing' })
  }

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
  if (!token) return json(req, 401, { error: 'Missing authorization token' })

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  // 1. Verify caller JWT and Owner role in database
  const { data: userData, error: userErr } = await admin.auth.getUser(token)
  if (userErr || !userData.user || !userData.user.email) {
    return json(req, 401, { error: 'Invalid session. Sign in again.' })
  }

  const { data: profile, error: profErr } = await admin
    .from('user_profiles')
    .select('id, role, is_active')
    .eq('id', userData.user.id)
    .single()

  if (profErr || !profile || !profile.is_active || profile.role !== 'owner') {
    return json(req, 403, { error: 'Only an active owner can reset the database.' })
  }

  let body: Record<string, unknown>
  try {
    body = await req.json()
  } catch {
    return json(req, 400, { error: 'Invalid JSON body' })
  }

  const confirmation = String(body.confirmation_phrase ?? '').trim()
  if (confirmation !== 'RESET DATABASE') {
    return json(req, 400, { error: 'Type RESET DATABASE exactly to confirm.' })
  }

  const password = String(body.password ?? '')
  if (!password) {
    return json(req, 400, { error: 'Enter your owner password to confirm reset.' })
  }

  const mode = String(body.mode ?? 'transactions')
  if (mode !== 'transactions' && mode !== 'full') {
    return json(req, 400, { error: 'Invalid reset mode.' })
  }
  const clearBusiness = Boolean(body.clear_business) && mode === 'full'

  // 2. Re-verify owner password live against Supabase Auth
  const verifier = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const { data: signInData, error: signInErr } = await verifier.auth.signInWithPassword({
    email: userData.user.email,
    password,
  })
  if (signInErr || !signInData.user || signInData.user.id !== userData.user.id) {
    return json(req, 403, { error: 'Incorrect password. Database was NOT reset.' })
  }
  // Best-effort cleanup of the throwaway verification session so auth.sessions does not accumulate rows
  if (signInData.session) {
    try {
      await verifier.auth.signOut({ scope: 'local' })
    } catch {
      // Ignore cleanup errors; password was already verified
    }
  }

  // 3. Execute atomic reset RPC (keeps logins, states, HSN/SAC, and audit logs intact)
  const { data: rpcRes, error: rpcErr } = await admin.rpc('reset_business_data_tx', {
    p_actor_id: userData.user.id,
    p_mode: mode,
    p_clear_business: clearBusiness,
  })
  if (rpcErr) {
    return json(req, 400, { error: rpcErr.message })
  }

  return json(req, 200, rpcRes)
})
