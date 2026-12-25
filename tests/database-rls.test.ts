import { readFileSync } from 'node:fs'
import path from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { beforeAll, describe, expect, it } from 'vitest'

const MIGRATIONS_DIR = path.resolve(process.cwd(), 'supabase/migrations')

const OWNER_ID = '11111111-1111-1111-1111-111111111111'
const STAFF_ID = '22222222-2222-2222-2222-222222222222'
const PRODUCT_ID = '33333333-3333-3333-3333-333333333333'

let db: PGlite

beforeAll(async () => {
  db = new PGlite()

  // Minimal Supabase auth shim for real Postgres RLS testing
  await db.exec(`
    CREATE SCHEMA auth;
    CREATE TABLE auth.users (
      id uuid PRIMARY KEY,
      email text NOT NULL UNIQUE
    );
    CREATE ROLE anon NOLOGIN;
    CREATE ROLE authenticated NOLOGIN;
    CREATE ROLE service_role NOLOGIN BYPASSRLS;

    CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
      SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;
  `)

  const m1 = readFileSync(path.join(MIGRATIONS_DIR, '20261225000001_core_schema.sql'), 'utf8')
  const m2 = readFileSync(path.join(MIGRATIONS_DIR, '20261225000002_security_rls_triggers.sql'), 'utf8')
  const m3 = readFileSync(path.join(MIGRATIONS_DIR, '20261225000003_seed_reference_data.sql'), 'utf8')

  await db.exec(m1)
  await db.exec(m2)
  await db.exec(m3)

  // Seed test owner, staff, product, and owner-only cost
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES
      ('${OWNER_ID}', 'owner@example.in'),
      ('${STAFF_ID}', 'staff@example.in');
    INSERT INTO public.user_profiles (id, email, full_name, role, is_active) VALUES
      ('${OWNER_ID}', 'owner@example.in', 'Test Owner', 'owner', true),
      ('${STAFF_ID}', 'staff@example.in', 'Test Staff', 'staff', true);
    INSERT INTO public.products (id, item_kind, category, name, hsn_sac, unit, selling_price, gst_rate) VALUES
      ('${PRODUCT_ID}', 'goods', 'camera', '2MP Dome Camera', '8525', 'Nos', 1500.0000, 18.00);
    INSERT INTO public.product_costs (product_id, purchase_price) VALUES
      ('${PRODUCT_ID}', 950.0000);
    INSERT INTO public.expenses (category, description, amount, payment_mode) VALUES
      ('fuel', 'Site travel', 450.00, 'cash');
  `)
})

async function asRole<T>(role: 'anon' | 'authenticated', uid: string | null, fn: () => Promise<T>): Promise<T> {
  await db.exec('BEGIN')
  try {
    await db.exec(`SET LOCAL ROLE ${role}`)
    await db.exec(`SELECT set_config('request.jwt.claim.sub', '${uid ?? ''}', true)`)
    const result = await fn()
    await db.exec('ROLLBACK')
    return result
  } catch (err) {
    await db.exec('ROLLBACK')
    throw err
  }
}

describe('Schema invariants & seed data', () => {
  it('contains zero floating-point columns in public schema', async () => {
    const res = await db.query<{ table_name: string; column_name: string; data_type: string }>(`
      SELECT table_name, column_name, data_type
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND data_type IN ('real', 'double precision')
    `)
    expect(res.rows).toEqual([])
  })

  it('enables RLS on every public table', async () => {
    const res = await db.query<{ tablename: string; rowsecurity: boolean }>(`
      SELECT tablename, rowsecurity
      FROM pg_tables
      WHERE schemaname = 'public' AND rowsecurity = false
    `)
    expect(res.rows).toEqual([])
  })

  it('does not store purchase_price on products table', async () => {
    const res = await db.query<{ column_name: string }>(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'products' AND column_name ILIKE '%purchase%'
    `)
    expect(res.rows).toEqual([])
  })

  it('seeds UTGST flags accurately and computes FY rollover on 1 April', async () => {
    const uts = await db.query<{ code: string }>(`
      SELECT code FROM public.indian_states WHERE is_ut_without_legislature = true ORDER BY code
    `)
    expect(uts.rows.map((r) => r.code)).toEqual(['04', '26', '31', '35', '38', '97'])

    const sgstUts = await db.query<{ code: string; is_ut_without_legislature: boolean }>(`
      SELECT code, is_ut_without_legislature FROM public.indian_states WHERE code IN ('01', '07', '34') ORDER BY code
    `)
    expect(sgstUts.rows.every((r) => r.is_ut_without_legislature === false)).toBe(true)

    const fy = await db.query<{ mar31: string; apr01: string }>(`
      SELECT public.current_fy_code('2027-03-31'::date) AS mar31,
             public.current_fy_code('2027-04-01'::date) AS apr01
    `)
    expect(fy.rows[0]).toEqual({ mar31: '26-27', apr01: '27-28' })
  })

  it('seeds editable starter HSN/SAC codes labelled confirm with CA', async () => {
    const res = await db.query<{ code: string; needs_ca_confirmation: boolean }>(`
      SELECT code, needs_ca_confirmation FROM public.hsn_sac_codes ORDER BY code
    `)
    expect(res.rows.map((r) => r.code)).toEqual(['8471', '8504', '8521', '8525', '8528', '8544', '9987'])
    expect(res.rows.every((r) => r.needs_ca_confirmation)).toBe(true)
  })
})

describe('RLS & Role Enforcement (Anon / Staff / Owner)', () => {
  it('blocks anon from reading business tables', async () => {
    await expect(
      asRole('anon', null, () => db.query('SELECT * FROM public.business_settings')),
    ).rejects.toThrow(/permission denied/i)
    await expect(
      asRole('anon', null, () => db.query('SELECT * FROM public.product_costs')),
    ).rejects.toThrow(/permission denied/i)
  })

  it('denies Staff access to purchase prices, expenses, audit logs, and storage usage RPC', async () => {
    await asRole('authenticated', STAFF_ID, async () => {
      const products = await db.query('SELECT id, name, selling_price FROM public.products')
      expect(products.rows).toHaveLength(1)

      const costs = await db.query('SELECT * FROM public.product_costs')
      expect(costs.rows).toEqual([])

      const expenses = await db.query('SELECT * FROM public.expenses')
      expect(expenses.rows).toEqual([])

      const logs = await db.query('SELECT * FROM public.audit_logs')
      expect(logs.rows).toEqual([])

      const allProfiles = await db.query('SELECT id FROM public.user_profiles')
      expect(allProfiles.rows).toEqual([{ id: STAFF_ID }])

      await expect(db.query('SELECT public.get_storage_usage_summary()')).rejects.toThrow(/Owner access required/i)
    })
  })

  it('blocks Staff from mutating settings, product_costs, sequences, or creating credit notes', async () => {
    await expect(
      asRole('authenticated', STAFF_ID, () =>
        db.query(`UPDATE public.business_settings SET legal_name = 'Hacked' WHERE id = 1`),
      ),
    ).resolves.toMatchObject({ affectedRows: 0 })

    await expect(
      asRole('authenticated', STAFF_ID, () =>
        db.query(`UPDATE public.product_costs SET purchase_price = 1 WHERE product_id = '${PRODUCT_ID}'`),
      ),
    ).resolves.toMatchObject({ affectedRows: 0 })

    await expect(
      asRole('authenticated', STAFF_ID, () =>
        db.query(`INSERT INTO public.documents (doc_type, status) VALUES ('credit_note', 'draft')`),
      ),
    ).rejects.toThrow(/row-level security/i)

    await expect(
      asRole('authenticated', STAFF_ID, () =>
        db.query(`INSERT INTO public.documents (doc_type, status, fy_code, doc_no) VALUES ('invoice', 'unpaid', '26-27', 'INV/26-27/0001')`),
      ),
    ).rejects.toThrow(/only be created as drafts/i)
  })

  it('allows Owner full access and records append-only audit logs', async () => {
    await asRole('authenticated', OWNER_ID, async () => {
      const costs = await db.query<{ purchase_price: string }>('SELECT purchase_price FROM public.product_costs')
      expect(costs.rows).toEqual([{ purchase_price: '950.0000' }])

      await db.query(`UPDATE public.business_settings SET legal_name = 'SecureVision CCTV' WHERE id = 1`)
      const logs = await db.query<{ entity_table: string; action: string }>(`
        SELECT entity_table, action FROM public.audit_logs
        WHERE entity_table = 'business_settings' AND action = 'update'
      `)
      expect(logs.rows.length).toBeGreaterThanOrEqual(1)

      const usage = await db.query<{ summary: { db_limit_bytes: number; storage_limit_bytes: number } }>(`
        SELECT public.get_storage_usage_summary() AS summary
      `)
      expect(usage.rows[0]?.summary.db_limit_bytes).toBe(524288000)

      await expect(db.query(`DELETE FROM public.audit_logs`)).rejects.toThrow(/permission denied/i)
    })
  })

  it('enforces document immutability even on privileged updates', async () => {
    await expect(
      db.query(`INSERT INTO public.documents (doc_type, status, fy_code, doc_no) VALUES ('invoice', 'unpaid', '26-27', 'INV/26-27/9999')`),
    ).rejects.toThrow(/only be created as drafts/i)

    await db.exec('BEGIN')
    try {
      await db.exec(`SELECT set_config('app.allow_doc_state_update', 'on', true)`)
      await db.exec(`INSERT INTO public.documents (id, doc_type, status, fy_code, doc_no, grand_total) VALUES ('44444444-4444-4444-4444-444444444444', 'invoice', 'unpaid', '26-27', 'INV/26-27/0001', 1000.00)`)
      await db.exec(`SELECT set_config('app.allow_doc_state_update', 'off', true)`)
      await db.exec('SAVEPOINT sp_update')
      await expect(
        db.query(`UPDATE public.documents SET grand_total = 1.00 WHERE id = '44444444-4444-4444-4444-444444444444'`),
      ).rejects.toThrow(/cannot be edited directly/i)
      await db.exec('ROLLBACK TO SAVEPOINT sp_update')
      await db.exec('SAVEPOINT sp_delete')
      await expect(
        db.query(`DELETE FROM public.documents WHERE id = '44444444-4444-4444-4444-444444444444'`),
      ).rejects.toThrow(/cannot be deleted/i)
      await db.exec('ROLLBACK TO SAVEPOINT sp_delete')
    } finally {
      await db.exec('ROLLBACK')
    }
  })
})
