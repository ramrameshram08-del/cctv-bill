// Supabase Edge Function: manage-staff (Owner only)
// Creates staff accounts (email + password, email_confirm: true — no OTP/email rate limits),
// resets staff passwords, updates name/phone, and enables/disables staff access.
// Deploy with: supabase functions deploy manage-staff

import { createClient } from 'npm:@supabase/supabase-js@2.121.0'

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

function jsonResponse(req: Request, status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), 'Content-Type': 'application/json' },
  })
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders(req) })
  }
  if (req.method !== 'POST') {
    return jsonResponse(req, 405, { error: 'Method not allowed' })
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse(req, 500, { error: 'Server configuration missing' })
  }

  const authHeader = req.headers.get('Authorization') ?? ''
  const token = authHeader.replace(/^Bearer\s+/i, '').trim()
  if (!token) {
    return jsonResponse(req, 401, { error: 'Missing authorization token' })
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  // Verify caller JWT and Owner role in DB
  const { data: userData, error: userError } = await admin.auth.getUser(token)
  if (userError || !userData.user) {
    return jsonResponse(req, 401, { error: 'Invalid session' })
  }
  const callerId = userData.user.id
  const { data: callerProfile, error: callerErr } = await admin
    .from('user_profiles')
    .select('role, is_active')
    .eq('id', callerId)
    .single()

  if (callerErr || !callerProfile || !callerProfile.is_active || callerProfile.role !== 'owner') {
    return jsonResponse(req, 403, { error: 'Only an active owner can manage staff accounts' })
  }

  let payload: Record<string, unknown>
  try {
    payload = await req.json()
  } catch {
    return jsonResponse(req, 400, { error: 'Invalid JSON body' })
  }

  const action = String(payload.action ?? '')

  if (action === 'create') {
    const email = String(payload.email ?? '').trim().toLowerCase()
    const password = String(payload.password ?? '')
    const fullName = String(payload.full_name ?? '').trim()
    const phone = String(payload.phone ?? '').trim()

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return jsonResponse(req, 400, { error: 'Enter a valid email address' })
    }
    if (password.length < 10) {
      return jsonResponse(req, 400, { error: 'Password must be at least 10 characters' })
    }
    if (!fullName) {
      return jsonResponse(req, 400, { error: 'Full name is required' })
    }

    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName },
    })
    if (createErr || !created.user) {
      return jsonResponse(req, 400, { error: createErr?.message ?? 'Could not create user' })
    }

    const { error: profileErr } = await admin.from('user_profiles').insert({
      id: created.user.id,
      email,
      full_name: fullName,
      phone,
      role: 'staff',
      is_active: true,
    })
    if (profileErr) {
      await admin.auth.admin.deleteUser(created.user.id)
      return jsonResponse(req, 500, { error: 'Could not create staff profile' })
    }

    await admin.from('audit_logs').insert({
      actor_id: callerId,
      action: 'staff_created',
      entity_table: 'user_profiles',
      entity_id: created.user.id,
      after_data: { email, full_name: fullName, role: 'staff', is_active: true },
    })

    return jsonResponse(req, 201, { id: created.user.id, email, full_name: fullName, role: 'staff' })
  }

  const targetId = String(payload.user_id ?? '').trim()
  if (!/^[0-9a-f-]{36}$/i.test(targetId)) {
    return jsonResponse(req, 400, { error: 'Valid user_id is required' })
  }

  const { data: target, error: targetErr } = await admin
    .from('user_profiles')
    .select('id, email, role, is_active, full_name, phone')
    .eq('id', targetId)
    .single()
  if (targetErr || !target) {
    return jsonResponse(req, 404, { error: 'User not found' })
  }

  if (action === 'reset_password') {
    const newPassword = String(payload.password ?? '')
    if (newPassword.length < 10) {
      return jsonResponse(req, 400, { error: 'Password must be at least 10 characters' })
    }
    if (target.role === 'owner' && target.id !== callerId) {
      return jsonResponse(req, 403, { error: 'Cannot reset another owner password' })
    }
    const { error: pwErr } = await admin.auth.admin.updateUserById(targetId, { password: newPassword })
    if (pwErr) {
      return jsonResponse(req, 400, { error: pwErr.message })
    }
    await admin.from('audit_logs').insert({
      actor_id: callerId,
      action: 'staff_password_reset',
      entity_table: 'user_profiles',
      entity_id: targetId,
      reason: 'Password reset by owner',
    })
    return jsonResponse(req, 200, { ok: true })
  }

  if (action === 'set_active') {
    const isActive = Boolean(payload.is_active)
    if (target.role === 'owner') {
      return jsonResponse(req, 400, { error: 'Owner accounts cannot be disabled here' })
    }
    const { error: authErr } = await admin.auth.admin.updateUserById(targetId, {
      ban_duration: isActive ? 'none' : '876000h',
    })
    if (authErr) {
      return jsonResponse(req, 400, { error: authErr.message })
    }
    const { error: updErr } = await admin
      .from('user_profiles')
      .update({ is_active: isActive })
      .eq('id', targetId)
    if (updErr) {
      return jsonResponse(req, 500, { error: updErr.message })
    }
    await admin.from('audit_logs').insert({
      actor_id: callerId,
      action: isActive ? 'staff_enabled' : 'staff_disabled',
      entity_table: 'user_profiles',
      entity_id: targetId,
      before_data: { is_active: target.is_active },
      after_data: { is_active: isActive },
    })
    return jsonResponse(req, 200, { ok: true, is_active: isActive })
  }

  if (action === 'update_profile') {
    const fullName = String(payload.full_name ?? '').trim()
    const phone = String(payload.phone ?? '').trim()
    if (!fullName) {
      return jsonResponse(req, 400, { error: 'Full name is required' })
    }
    const { error: updErr } = await admin
      .from('user_profiles')
      .update({ full_name: fullName, phone })
      .eq('id', targetId)
    if (updErr) {
      return jsonResponse(req, 500, { error: updErr.message })
    }
    return jsonResponse(req, 200, { ok: true })
  }

  return jsonResponse(req, 400, { error: `Unknown action: ${action}` })
})
