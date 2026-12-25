// Supabase Edge Function: finalize-document
// Recomputes ALL GST amounts server-side using the shared pure-TS module (_shared/gst/),
// checks CGST Rule 46 compliance & role rules, then executes `finalize_document_tx` atomically.

import { createClient } from '@supabase/supabase-js'
import { calculateDocumentGst, type BillDocType, type GstLineInput } from '../_shared/gst/index.ts'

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
  if (!supabaseUrl || !serviceRoleKey) return json(req, 500, { error: 'Server configuration missing' })

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
  if (!token) return json(req, 401, { error: 'Missing authorization token' })

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  const { data: userData, error: userErr } = await admin.auth.getUser(token)
  if (userErr || !userData.user) return json(req, 401, { error: 'Invalid session' })

  const { data: profile, error: profErr } = await admin
    .from('user_profiles')
    .select('id, role, is_active')
    .eq('id', userData.user.id)
    .single()
  if (profErr || !profile || !profile.is_active) {
    return json(req, 403, { error: 'Active account required' })
  }

  let body: Record<string, unknown>
  try {
    body = await req.json()
  } catch {
    return json(req, 400, { error: 'Invalid JSON' })
  }

  const requestedType = String(body.doc_type ?? 'invoice') as BillDocType
  const ownerOnlyTypes: BillDocType[] = ['credit_note', 'debit_note']
  if (ownerOnlyTypes.includes(requestedType) && profile.role !== 'owner') {
    return json(req, 403, { error: 'Only the owner can issue Credit or Debit Notes' })
  }

  const idempotencyKey = String(body.idempotency_key ?? '').trim()
  if (!idempotencyKey) return json(req, 400, { error: 'idempotency_key is required' })

  const [{ data: business, error: bizErr }, { data: states }] = await Promise.all([
    admin.from('business_settings').select('*').eq('id', 1).single(),
    admin.from('indian_states').select('code, name'),
  ])
  if (bizErr || !business) return json(req, 500, { error: 'Business settings not loaded' })
  if (!business.state_code) {
    return json(req, 400, { error: 'Set your business state in Business Settings before finalising.' })
  }

  const stateNameMap = new Map((states ?? []).map((s) => [s.code, s.name]))

  const customerId = body.customer_id ? String(body.customer_id) : null
  let customerRow: Record<string, unknown> | null = null
  if (customerId) {
    const { data, error } = await admin.from('customers').select('*').eq('id', customerId).single()
    if (error || !data) return json(req, 400, { error: 'Selected customer not found' })
    customerRow = data
  } else {
    return json(req, 400, { error: 'Select a customer before finalising.' })
  }

  const siteId = body.site_id ? String(body.site_id) : null
  let siteRow: Record<string, unknown> | null = null
  if (siteId) {
    const { data } = await admin.from('customer_sites').select('*').eq('id', siteId).single()
    siteRow = data ?? null
  }

  const rawLines = Array.isArray(body.lines) ? (body.lines as GstLineInput[]) : []
  const calc = calculateDocumentGst({
    docType: requestedType,
    docDate: String(body.doc_date ?? new Date().toISOString().slice(0, 10)),
    business: {
      stateCode: business.state_code,
      gstType: business.gst_type,
      turnoverBand: business.turnover_band,
      rule46CheckMode: business.rule46_check_mode,
      ewayInterstateLimit: String(business.eway_interstate_limit),
      ewayIntrastateLimit: String(business.eway_intrastate_limit),
    },
    customer: {
      customerType: String(customerRow.customer_type) === 'b2b' ? 'b2b' : 'b2c',
      name: String(customerRow.name ?? ''),
      gstin: String(customerRow.gstin ?? ''),
      billingAddress: String(customerRow.billing_address ?? ''),
      stateCode: customerRow.state_code ? String(customerRow.state_code) : null,
    },
    site: siteRow
      ? {
          address: String(siteRow.address ?? ''),
          stateCode: siteRow.state_code ? String(siteRow.state_code) : null,
        }
      : null,
    supplyType: (String(body.supply_type ?? 'installation') as 'installation' | 'counter' | 'delivery' | 'service'),
    placeOfSupplyOverride: body.place_of_supply_code ? String(body.place_of_supply_code) : null,
    isRcm: Boolean(body.is_rcm),
    billDiscountType: String(body.bill_discount_type) === 'percent' ? 'percent' : 'amount',
    billDiscountValue: String(body.bill_discount_value ?? '0'),
    lines: rawLines,
  })

  if (calc.blockingErrors.length > 0) {
    return json(req, 400, {
      error: calc.blockingErrors[0],
      blocking_errors: calc.blockingErrors,
      warnings: calc.warnings,
    })
  }

  // Defense-in-depth stock check before RPC (RPC also locks rows FOR UPDATE atomically)
  if (['invoice', 'bill_of_supply', 'delivery_challan'].includes(calc.resolvedDocType)) {
    const needed = new Map<string, number>()
    for (const l of calc.lines) {
      if (l.productId && l.itemKind === 'goods') {
        needed.set(l.productId, (needed.get(l.productId) ?? 0) + Number(l.quantity))
      }
    }
    if (needed.size > 0) {
      const { data: prods } = await admin
        .from('products')
        .select('id, name, stock_qty, unit')
        .in('id', Array.from(needed.keys()))
      for (const p of prods ?? []) {
        const reqQty = needed.get(p.id) ?? 0
        if (Number(p.stock_qty) < reqQty) {
          return json(req, 400, {
            error: `Insufficient stock for "${p.name}": only ${Number(p.stock_qty)} ${p.unit} available, requested ${reqQty} ${p.unit}.`,
          })
        }
      }
    }
  }

  const businessSnapshot = {
    legal_name: business.legal_name,
    trade_name: business.trade_name,
    address_line1: business.address_line1,
    address_line2: business.address_line2,
    city: business.city,
    pincode: business.pincode,
    state_code: business.state_code,
    state_name: stateNameMap.get(business.state_code) ?? '',
    phone: business.phone,
    email: business.email,
    gstin: business.gstin,
    pan: business.pan,
    gst_type: business.gst_type,
    turnover_band: business.turnover_band,
    bank_name: business.bank_name,
    bank_account_name: business.bank_account_name,
    bank_account_no: business.bank_account_no,
    bank_ifsc: business.bank_ifsc,
    bank_branch: business.bank_branch,
    upi_id: business.upi_id,
    upi_payee_name: business.upi_payee_name,
    logo_storage_path: business.logo_storage_path,
    signature_storage_path: business.signature_storage_path,
    composition_notice: calc.compositionNotice,
    document_title: calc.documentTitle,
  }

  const customerSnapshot = {
    id: customerRow.id,
    customer_type: customerRow.customer_type,
    name: customerRow.name,
    contact_person: customerRow.contact_person,
    mobile: customerRow.mobile,
    email: customerRow.email,
    gstin: customerRow.gstin,
    billing_address: customerRow.billing_address,
    city: customerRow.city,
    pincode: customerRow.pincode,
    state_code: customerRow.state_code,
    state_name: customerRow.state_code ? (stateNameMap.get(String(customerRow.state_code)) ?? '') : '',
  }

  const siteSnapshot = siteRow
    ? {
        id: siteRow.id,
        site_name: siteRow.site_name,
        address: siteRow.address,
        city: siteRow.city,
        pincode: siteRow.pincode,
        state_code: siteRow.state_code,
        state_name: siteRow.state_code ? (stateNameMap.get(String(siteRow.state_code)) ?? '') : '',
        contact_name: siteRow.contact_name,
        contact_mobile: siteRow.contact_mobile,
      }
    : {}

  const { data: rpcRes, error: rpcErr } = await admin.rpc('finalize_document_tx', {
    p_actor_id: profile.id,
    p_draft_id: body.draft_id ?? null,
    p_idempotency_key: idempotencyKey,
    p_doc: {
      doc_type: calc.resolvedDocType,
      doc_date: String(body.doc_date),
      due_date: body.due_date ?? null,
      valid_until: body.valid_until ?? null,
      customer_id: customerId,
      site_id: siteId,
      source_doc_id: body.source_doc_id ?? null,
      supply_type: String(body.supply_type ?? 'installation'),
      place_of_supply_code: calc.placeOfSupplyCode,
      tax_regime: calc.taxRegime,
      is_rcm: calc.isRcm,
      bill_discount_type: String(body.bill_discount_type) === 'percent' ? 'percent' : 'amount',
      bill_discount_value: String(body.bill_discount_value ?? '0'),
      gross_subtotal: calc.grossSubtotal,
      discount_total: calc.discountTotal,
      taxable_total: calc.taxableTotal,
      cgst_total: calc.cgstTotal,
      sgst_total: calc.sgstTotal,
      utgst_total: calc.utgstTotal,
      igst_total: calc.igstTotal,
      tax_total: calc.taxTotal,
      round_off: calc.roundOff,
      grand_total: calc.grandTotal,
      payable_total: calc.payableTotal,
      business_snapshot: businessSnapshot,
      customer_snapshot: customerSnapshot,
      site_snapshot: siteSnapshot,
      hsn_summary: calc.hsnSummary,
      notes: String(body.notes ?? ''),
      terms: String(body.terms ?? business.terms_and_conditions ?? ''),
    },
    p_lines: calc.lines.map((l) => ({
      line_no: l.lineNo,
      product_id: l.productId,
      item_kind: l.itemKind,
      description: l.description,
      hsn_sac: l.hsnSac,
      quantity: l.quantity,
      unit: l.unit,
      unit_rate: l.unitRate,
      rate_includes_tax: l.rateIncludesTax,
      line_discount_type: l.lineDiscountType,
      line_discount_value: l.lineDiscountValue,
      bill_discount_share: l.billDiscountShare,
      taxable_value: l.taxableValue,
      gst_rate: l.gstRate,
      cgst_rate: l.cgstRate,
      sgst_rate: l.sgstRate,
      utgst_rate: l.utgstRate,
      igst_rate: l.igstRate,
      cgst_amount: l.cgstAmount,
      sgst_amount: l.sgstAmount,
      utgst_amount: l.utgstAmount,
      igst_amount: l.igstAmount,
      line_total: l.lineTotal,
      warranty_months: l.warrantyMonths,
      serial_numbers: l.serialNumbers,
    })),
    p_restock_on_cn: body.restock_on_cn !== false,
  })

  if (rpcErr) return json(req, 400, { error: rpcErr.message })
  return json(req, 200, { ...rpcRes, warnings: calc.warnings })
})
