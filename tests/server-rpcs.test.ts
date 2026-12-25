import { readFileSync } from 'node:fs'
import path from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { beforeAll, describe, expect, it } from 'vitest'

const MIGRATIONS_DIR = path.resolve(process.cwd(), 'supabase/migrations')
const OWNER_ID = '11111111-1111-1111-1111-111111111111'
const STAFF_ID = '22222222-2222-2222-2222-222222222222'
const PROD_ID = '33333333-3333-3333-3333-333333333333'
const CUST_ID = '44444444-4444-4444-4444-444444444444'
const SUPP_ID = '55555555-5555-5555-5555-555555555555'

let db: PGlite

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    CREATE SCHEMA auth;
    CREATE TABLE auth.users (id uuid PRIMARY KEY, email text NOT NULL UNIQUE);
    CREATE ROLE anon NOLOGIN;
    CREATE ROLE authenticated NOLOGIN;
    CREATE ROLE service_role NOLOGIN BYPASSRLS;
    CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
      SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;
  `)

  for (const file of [
    '20261225000001_core_schema.sql',
    '20261225000002_security_rls_triggers.sql',
    '20261225000003_seed_reference_data.sql',
    '20261225000005_server_rpcs.sql',
    '20261225000006_stock_and_integrity_fixes.sql',
    '20261225000007_reset_database_rpc.sql',
  ]) {
    await db.exec(readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8'))
  }

  await db.exec(`
    INSERT INTO auth.users VALUES ('${OWNER_ID}', 'owner@test.in'), ('${STAFF_ID}', 'staff@test.in');
    INSERT INTO public.user_profiles (id, email, full_name, role, is_active) VALUES
      ('${OWNER_ID}', 'owner@test.in', 'Owner', 'owner', true),
      ('${STAFF_ID}', 'staff@test.in', 'Staff', 'staff', true);
    INSERT INTO public.customers (id, customer_type, name, billing_address, state_code) VALUES
      ('${CUST_ID}', 'b2c', 'Apex Homes', 'Pune', '27');
    INSERT INTO public.suppliers (id, name, state_code) VALUES
      ('${SUPP_ID}', 'HikDist India', '27');
    INSERT INTO public.products (id, item_kind, category, name, hsn_sac, unit, selling_price, gst_rate, stock_qty, track_serial, warranty_months) VALUES
      ('${PROD_ID}', 'goods', 'camera', 'Dome Cam 2MP', '8525', 'Nos', 1500.0000, 18.00, 10.000, true, 24);
    INSERT INTO public.product_costs (product_id, purchase_price) VALUES ('${PROD_ID}', 900.0000);
  `)
})

describe('Transactional RPCs (Numbering, Idempotency, FY rollover, Cancel, Payments, Purchases)', () => {
  it('assigns consecutive numbers, replays idempotency keys, and rolls over FY on 1 April 2027', async () => {
    const docPayload = (date: string, total = '1770.00') =>
      JSON.stringify({
        doc_type: 'invoice',
        doc_date: date,
        customer_id: CUST_ID,
        supply_type: 'counter',
        place_of_supply_code: '27',
        tax_regime: 'intra_state',
        gross_subtotal: '1500.00',
        discount_total: '0.00',
        taxable_total: '1500.00',
        cgst_total: '135.00',
        sgst_total: '135.00',
        utgst_total: '0.00',
        igst_total: '0.00',
        tax_total: '270.00',
        round_off: '0.00',
        grand_total: total,
        payable_total: total,
      })

    const linePayload = (serial: string) =>
      JSON.stringify([
        {
          line_no: 1,
          product_id: PROD_ID,
          item_kind: 'goods',
          description: 'Dome Cam 2MP',
          hsn_sac: '8525',
          quantity: '1.000',
          unit: 'Nos',
          unit_rate: '1500.0000',
          taxable_value: '1500.00',
          gst_rate: '18.00',
          cgst_rate: '9.00',
          sgst_rate: '9.00',
          utgst_rate: '0.00',
          igst_rate: '0.00',
          cgst_amount: '135.00',
          sgst_amount: '135.00',
          utgst_amount: '0.00',
          igst_amount: '0.00',
          line_total: '1770.00',
          warranty_months: 24,
          serial_numbers: [serial],
        },
      ])

    // Save 1 (idempotency key k1)
    const r1 = await db.query<{ out: { id: string; doc_no: string; idempotent_replay: boolean } }>(
      `SELECT public.finalize_document_tx($1::uuid, NULL, 'k1', $2::jsonb, $3::jsonb, true) AS out`,
      [OWNER_ID, docPayload('2026-12-25'), linePayload('SN-1001')],
    )
    expect(r1.rows[0]?.out.doc_no).toBe('INV/26-27/0001')
    expect(r1.rows[0]?.out.idempotent_replay).toBe(false)

    // Replay k1 (double tap) — must NOT increment sequence
    const replay = await db.query<{ out: { doc_no: string; idempotent_replay: boolean } }>(
      `SELECT public.finalize_document_tx($1::uuid, NULL, 'k1', $2::jsonb, $3::jsonb, true) AS out`,
      [OWNER_ID, docPayload('2026-12-25'), linePayload('SN-1001')],
    )
    expect(replay.rows[0]?.out.doc_no).toBe('INV/26-27/0001')
    expect(replay.rows[0]?.out.idempotent_replay).toBe(true)

    // Save 2 (same moment simulated sequentially under lock)
    const r2 = await db.query<{ out: { id: string; doc_no: string } }>(
      `SELECT public.finalize_document_tx($1::uuid, NULL, 'k2', $2::jsonb, $3::jsonb, true) AS out`,
      [STAFF_ID, docPayload('2026-12-26'), linePayload('SN-1002')],
    )
    expect(r2.rows[0]?.out.doc_no).toBe('INV/26-27/0002')

    // Case 6: First invoice on 1 April 2027 -> new 27-28 series
    const rApr = await db.query<{ out: { id: string; doc_no: string; fy_code: string } }>(
      `SELECT public.finalize_document_tx($1::uuid, NULL, 'k-apr', $2::jsonb, $3::jsonb, true) AS out`,
      [OWNER_ID, docPayload('2027-04-01'), linePayload('SN-1003')],
    )
    expect(rApr.rows[0]?.out.fy_code).toBe('27-28')
    expect(rApr.rows[0]?.out.doc_no).toBe('INV/27-28/0001')

    // Stock moved 10 -> 7
    const stock = await db.query<{ stock_qty: string }>(`SELECT stock_qty FROM public.products WHERE id = '${PROD_ID}'`)
    expect(stock.rows[0]?.stock_qty).toBe('7.000')

    // Staff cannot cancel invoice
    await expect(
      db.query(`SELECT public.cancel_document_tx($1::uuid, $2::uuid, 'Staff try')`, [STAFF_ID, r2.rows[0]?.out.id]),
    ).rejects.toThrow(/owner/i)

    // Owner cancels INV/26-27/0002 -> stock returns to 8, serial restored, number NOT reused
    await db.query(`SELECT public.cancel_document_tx($1::uuid, $2::uuid, 'Customer cancelled')`, [OWNER_ID, r2.rows[0]?.out.id])
    const stockAfterCancel = await db.query<{ stock_qty: string }>(`SELECT stock_qty FROM public.products WHERE id = '${PROD_ID}'`)
    expect(stockAfterCancel.rows[0]?.stock_qty).toBe('8.000')

    const snAfter = await db.query<{ status: string }>(`SELECT status FROM public.serial_numbers WHERE serial_no = 'SN-1002'`)
    expect(snAfter.rows[0]?.status).toBe('in_stock')

    const r3 = await db.query<{ out: { doc_no: string } }>(
      `SELECT public.finalize_document_tx($1::uuid, NULL, 'k3', $2::jsonb, $3::jsonb, true) AS out`,
      [OWNER_ID, docPayload('2026-12-27'), linePayload('SN-1004')],
    )
    expect(r3.rows[0]?.out.doc_no).toBe('INV/26-27/0003')

    // Payment allocation (part payment + reject over-allocation)
    const inv1Id = r1.rows[0]!.out.id
    await db.exec('BEGIN')
    await db.exec(`SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${STAFF_ID}', true);`)
    await db.query(
      `SELECT public.record_payment_tx($1::uuid, '2026-12-25'::date, 1000.00, 'upi', 'UTR123', '', $2::jsonb, 'pay-1')`,
      [CUST_ID, JSON.stringify([{ document_id: inv1Id, amount: '1000.00' }])],
    )
    const docStatus = await db.query<{ status: string; balance_due: string }>(`SELECT status, balance_due FROM public.documents WHERE id = '${inv1Id}'`)
    expect(docStatus.rows[0]).toEqual({ status: 'partly_paid', balance_due: '770.00' })

    // Staff denied profit summary & direct finalize RPC
    await db.exec('SAVEPOINT sp_profit')
    await expect(db.query(`SELECT public.get_owner_profit_summary('2026-04-01', '2027-03-31')`)).rejects.toThrow(/owner/i)
    await db.exec('ROLLBACK TO SAVEPOINT sp_profit')
    await db.exec('SAVEPOINT sp_fin')
    await expect(
      db.query(`SELECT public.finalize_document_tx($1::uuid, NULL, 'x', '{}'::jsonb, '[]'::jsonb, true)`, [STAFF_ID]),
    ).rejects.toThrow(/permission denied/i)
    await db.exec('ROLLBACK TO SAVEPOINT sp_fin')
    await db.exec('ROLLBACK')

    // Owner purchase adds stock + serial + updates product_costs
    await db.exec('BEGIN')
    await db.exec(`SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${OWNER_ID}', true);`)
    await db.query(`SELECT public.record_purchase_tx($1::jsonb, $2::jsonb)`, [
      JSON.stringify({
        supplier_id: SUPP_ID,
        bill_no: 'PUR-01',
        bill_date: '2026-12-25',
        is_return: false,
        place_of_supply_code: '27',
        taxable_total: '1800.00',
        cgst_total: '162.00',
        sgst_total: '162.00',
        utgst_total: '0.00',
        igst_total: '0.00',
        round_off: '0.00',
        grand_total: '2124.00',
      }),
      JSON.stringify([
        {
          product_id: PROD_ID,
          quantity: '2.000',
          unit_cost: '920.0000',
          gst_rate: '18.00',
          taxable_value: '1840.00',
          cgst_amount: '165.60',
          sgst_amount: '165.60',
          utgst_amount: '0.00',
          igst_amount: '0.00',
          line_total: '2171.20',
          serial_numbers: ['SN-PUR-1', 'SN-PUR-2'],
        },
      ]),
    ])
    const costUpd = await db.query<{ purchase_price: string }>(`SELECT purchase_price FROM public.product_costs WHERE product_id = '${PROD_ID}'`)
    expect(costUpd.rows[0]?.purchase_price).toBe('920.0000')
    const profit = await db.query<{ out: { net_profit: number } }>(`SELECT public.get_owner_profit_summary('2026-04-01', '2027-03-31') AS out`)
    expect(Number(profit.rows[0]?.out.net_profit)).toBeGreaterThan(0)
    await db.exec('COMMIT')
  })

  it('blocks overselling stock (including split lines), duplicate/sold serials, negative adjustments, and updates CN balance', async () => {
    const baseDoc = (docType: string, total: string, sourceId?: string) =>
      JSON.stringify({
        doc_type: docType,
        doc_date: '2026-12-28',
        customer_id: CUST_ID,
        source_doc_id: sourceId ?? null,
        supply_type: 'counter',
        place_of_supply_code: '27',
        tax_regime: 'intra_state',
        gross_subtotal: total,
        discount_total: '0.00',
        taxable_total: total,
        cgst_total: '0.00',
        sgst_total: '0.00',
        utgst_total: '0.00',
        igst_total: '0.00',
        tax_total: '0.00',
        round_off: '0.00',
        grand_total: total,
        payable_total: total,
      })

    const mkLine = (qty: string, serials: string[] = [], lineNo = 1) => ({
      line_no: lineNo,
      product_id: PROD_ID,
      item_kind: 'goods',
      description: 'Dome Cam 2MP',
      hsn_sac: '8525',
      quantity: qty,
      unit: 'Nos',
      unit_rate: '1500.0000',
      taxable_value: '1500.00',
      gst_rate: '0.00',
      cgst_rate: '0.00',
      sgst_rate: '0.00',
      utgst_rate: '0.00',
      igst_rate: '0.00',
      cgst_amount: '0.00',
      sgst_amount: '0.00',
      utgst_amount: '0.00',
      igst_amount: '0.00',
      line_total: '1500.00',
      warranty_months: 12,
      serial_numbers: serials,
    })

    // Oversell single line (current stock is 10)
    await expect(
      db.query(
        `SELECT public.finalize_document_tx($1::uuid, NULL, 'over-1', $2::jsonb, $3::jsonb, true)`,
        [OWNER_ID, baseDoc('invoice', '28500.00'), JSON.stringify([mkLine('19.000')])],
      ),
    ).rejects.toThrow(/Insufficient stock/i)

    // Oversell across split lines (6 + 6 = 12 > 10)
    await expect(
      db.query(
        `SELECT public.finalize_document_tx($1::uuid, NULL, 'over-split', $2::jsonb, $3::jsonb, true)`,
        [OWNER_ID, baseDoc('invoice', '18000.00'), JSON.stringify([mkLine('6.000', [], 1), mkLine('6.000', [], 2)])],
      ),
    ).rejects.toThrow(/Insufficient stock/i)

    // Selling an already-sold serial (SN-1001 was sold in test 1)
    await expect(
      db.query(
        `SELECT public.finalize_document_tx($1::uuid, NULL, 'dup-sn', $2::jsonb, $3::jsonb, true)`,
        [OWNER_ID, baseDoc('invoice', '1500.00'), JSON.stringify([mkLine('1.000', ['SN-1001'])])],
      ),
    ).rejects.toThrow(/already sold/i)

    // Negative adjustment below 0 blocked
    await db.exec('BEGIN')
    await db.exec(`SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${OWNER_ID}', true);`)
    await db.exec('SAVEPOINT sp_neg')
    await expect(
      db.query(`SELECT public.record_stock_adjustment_tx('${PROD_ID}'::uuid, -999, 'Oops')`),
    ).rejects.toThrow(/cannot go below 0/i)
    await db.exec('ROLLBACK TO SAVEPOINT sp_neg')
    await db.exec('ROLLBACK')

    // Credit Note linked to unpaid invoice reduces balance_due accurately
    const inv = await db.query<{ out: { id: string } }>(
      `SELECT public.finalize_document_tx($1::uuid, NULL, 'cn-src', $2::jsonb, $3::jsonb, true) AS out`,
      [OWNER_ID, baseDoc('invoice', '3000.00'), JSON.stringify([mkLine('2.000')])],
    )
    const srcId = inv.rows[0]!.out.id
    await db.query(
      `SELECT public.finalize_document_tx($1::uuid, NULL, 'cn-1', $2::jsonb, $3::jsonb, true)`,
      [OWNER_ID, baseDoc('credit_note', '1500.00', srcId), JSON.stringify([mkLine('1.000')])],
    )
    const afterCn = await db.query<{ balance_due: string; status: string }>(
      `SELECT balance_due, status FROM public.documents WHERE id = '${srcId}'`,
    )
    expect(afterCn.rows[0]).toEqual({ balance_due: '1500.00', status: 'partly_paid' })
  })

  it('enforces owner-only database reset, resets counters to 1, and preserves logins & audit logs', async () => {
    // Staff cannot call reset RPC
    await db.exec('BEGIN')
    await db.exec(`SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${STAFF_ID}', true);`)
    await db.exec('SAVEPOINT sp_staff_reset')
    await expect(
      db.query(`SELECT public.reset_business_data_tx('${STAFF_ID}'::uuid, 'transactions', false)`),
    ).rejects.toThrow(/permission denied/i)
    await db.exec('ROLLBACK TO SAVEPOINT sp_staff_reset')
    await db.exec('ROLLBACK')

    // Direct call with staff actor fails SQL owner check
    await expect(
      db.query(`SELECT public.reset_business_data_tx('${STAFF_ID}'::uuid, 'transactions', false)`),
    ).rejects.toThrow(/owner/i)

    // Transactions reset clears docs/payments/purchases/stock but keeps customer & product & logins
    await db.query(`SELECT public.reset_business_data_tx('${OWNER_ID}'::uuid, 'transactions', false)`)
    const docCount = await db.query<{ c: string }>(`SELECT count(*)::text AS c FROM public.documents`)
    expect(docCount.rows[0]?.c).toBe('0')
    const custCount = await db.query<{ c: string }>(`SELECT count(*)::text AS c FROM public.customers`)
    expect(custCount.rows[0]?.c).toBe('1')
    const prodAfter = await db.query<{ stock_qty: string }>(`SELECT stock_qty FROM public.products WHERE id = '${PROD_ID}'`)
    expect(prodAfter.rows[0]?.stock_qty).toBe('0.000')
    const seqAfter = await db.query<{ next_no: number }>(`SELECT next_no FROM public.document_sequences WHERE doc_type = 'invoice' AND fy_code = '26-27'`)
    expect(seqAfter.rows[0]?.next_no).toBe(1)

    // Audit logs stay intact and include database_reset
    const audit = await db.query<{ c: string }>(`SELECT count(*)::text AS c FROM public.audit_logs WHERE action = 'database_reset'`)
    expect(Number(audit.rows[0]?.c)).toBeGreaterThanOrEqual(1)

    // Full reset clears customers/products/suppliers while preserving logins & states & audit logs
    await db.query(`SELECT public.reset_business_data_tx('${OWNER_ID}'::uuid, 'full', true)`)
    const custFull = await db.query<{ c: string }>(`SELECT count(*)::text AS c FROM public.customers`)
    const prodFull = await db.query<{ c: string }>(`SELECT count(*)::text AS c FROM public.products`)
    const usersLeft = await db.query<{ c: string }>(`SELECT count(*)::text AS c FROM public.user_profiles`)
    expect(custFull.rows[0]?.c).toBe('0')
    expect(prodFull.rows[0]?.c).toBe('0')
    expect(usersLeft.rows[0]?.c).toBe('2')
  })
})
