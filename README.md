# CCTV Billing & GST Software

Free-tier, production-oriented Indian GST billing, inventory, serial-number tracking, installation, warranty, and AMC app built for laptop and mobile (installable PWA).

- **Frontend:** React 19, TypeScript (strict), Vite 8, Tailwind CSS 4, `vite-plugin-pwa`, TanStack Query, React Hook Form, Zod, `decimal.js`, `@react-pdf/renderer` (local Noto Sans TTF with `₹`), `qrcode`, `@zxing/browser`, `papaparse`, `exceljs` (lazy-loaded), `idb`.
- **Backend:** Supabase Free (Postgres + Auth + Storage + Realtime + Edge Functions).
- **Hosting:** Cloudflare Pages Free (`*.pages.dev`, static SPA; commercial use permitted).
- **CI & Backups:** GitHub Free private repo + GitHub Actions (`.github/workflows/ci.yml` and `.github/workflows/daily-backup.yml`).
- **Single GST Engine:** `supabase/functions/_shared/gst/` — pure TypeScript (`ROUND_HALF_UP`, zero floats), shared between browser preview (`@gst/*`) and the `finalize-document` Edge Function.

> **Never** generate or imitate IRNs, e-invoice QR codes, or e-way bill numbers in this app. Confirm starter HSN/SAC codes with your CA. All GST reports are labelled **"For review by your CA"**.

---

## 1. Local Commands

```bash
npm install
npm run dev        # local Vite dev server (http://localhost:5173)
npm run typecheck  # strict TypeScript check
npm run lint       # ESLint (0 warnings expected)
npm run test       # Vitest + real Postgres WASM (PGlite) RLS & RPC tests
npm run build      # production build + PWA service worker in dist/
```

---

## 2. Free-Tier Setup (Test First, Then Live)

### Step A — Create 2 free Supabase projects
Supabase Free allows **2 active projects** per org: `cctv-billing-test` and `cctv-billing-live`.
1. Open **SQL Editor** in each project and run all 5 files in `supabase/migrations/` **in order**:
   1. `20261225000001_core_schema.sql`
   2. `20261225000002_security_rls_triggers.sql`
   3. `20261225000003_seed_reference_data.sql`
   4. `20261225000004_storage.sql`
   5. `20261225000005_server_rpcs.sql`
2. In **Database → Replication**, enable Realtime for: `customers`, `customer_sites`, `products`, `product_costs`, `documents`, `document_lines`, `payments`, `serial_numbers`, `installation_jobs`, `amc_contracts`, `amc_visits`, `complaint_tickets`, `expenses`.
3. In **Authentication → Providers → Email**: **disable public sign-ups** (`Allow new users to sign up = OFF`).
4. In **Authentication → Users**, click **Add User** (enable **Auto Confirm User**) to create the Owner account. Copy its UUID and run:
   ```sql
   INSERT INTO public.user_profiles (id, email, full_name, role, is_active)
   VALUES ('PASTE-AUTH-USER-UUID', 'owner@yourbusiness.in', 'Business Owner', 'owner', true);
   ```

### Step B — Deploy Edge Functions (Supabase CLI)
```bash
npm install -g supabase   # or use npx supabase
supabase login
supabase link --project-ref YOUR_PROJECT_REF
supabase secrets set ALLOWED_ORIGINS="https://YOUR-SITE.pages.dev,http://localhost:5173"
supabase functions deploy manage-staff --no-verify-jwt
supabase functions deploy finalize-document --no-verify-jwt
supabase functions deploy cancel-document --no-verify-jwt
supabase functions deploy export-all-data --no-verify-jwt
```
*(Each function verifies the caller JWT and database role internally.)*

### Step C — Configure browser `.env` & Cloudflare Pages
Copy `.env.example` to `.env` for local runs (never put `service_role` key in `.env`!):
```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_PUBLIC_ANON_KEY
```
On **Cloudflare Pages Free**:
- Connect your private GitHub repo.
- Build command: `npm run build`
- Output directory: `dist`
- Add environment variables `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (use **test** project for preview branch, **live** project for `main`).

### Step D — Daily Encrypted Backups (GitHub Actions)
In GitHub Repo → **Settings → Secrets and variables → Actions**, add:
1. `SUPABASE_DB_POOLER_URL` — Live project **Session Pooler** URI (IPv4 port `5432`, required by GitHub Ubuntu runners!).
2. `SUPABASE_TEST_DB_POOLER_URL` *(optional)* — Test project Session Pooler URI (pings `SELECT 1` daily so the test project never pauses).
3. `BACKUP_PASSPHRASE` — Strong random passphrase (20+ chars).

**Where to keep your passphrase:**
- Save in a trusted **password manager** (e.g., Bitwarden Free).
- Write **one offline printed copy** stored in a locked physical safe.
- **Never** commit it to Git or `.env`. Without it, encrypted backups cannot be decrypted!

**How to test restoring one backup (do this before live use!):**
1. Download the `.sql.gz.gpg` artifact from GitHub Actions → *Daily Encrypted Database Backup*.
2. Decrypt and restore into your **test** project (never overwrite live!):
   ```bash
   gpg -d live-db-YYYY-MM-DD_HHMM.sql.gz.gpg | gunzip > restore.sql
   psql "$TEST_POOLER_URL" -f restore.sql
   ```
3. Verify invoice counts, serial numbers, and `business_settings` in the test app.

*(Note: `pg_dump` backs up Postgres tables only, not Supabase Storage objects like logos/signatures/job photos. Download Storage files separately periodically if needed.)*

---

## 3. Honest Status & Limitations

- **Verified locally:** strict TypeScript (`typecheck`), ESLint (`0` errors/warnings), unit tests (GST math incl. all Section 12 cases, Indian words, GSTIN check digit, formula-injection hygiene), **real Postgres WASM (`@electric-sql/pglite`)** executing migrations `000001..000003` + `000005` (RLS, `product_costs` denial, `anon` denial, immutability triggers, `FOR UPDATE` consecutive numbering, idempotency replay, FY `27-28` rollover, cancellation stock reversal, payment allocation, profit RPC role gate), production Vite build + PWA service worker + Noto Sans `₹` font `cmap` verification, and responsive browser check (`1440px` & `375px`).
- **Not verified locally (requires your live accounts / phones):**
  - Deploying and invoking the 4 Deno Edge Functions on live Supabase (`supabase` CLI, Docker, and `deno` are not installed on this PC).
  - Running `20261225000004_storage.sql` and uploading logos/signatures/job photos to Supabase Storage.
  - Real Android & iPhone PDF viewer check (`₹` glyph rendering + WhatsApp Web Share sheet).
  - Live concurrent two-device save load test across real network connections (covered logically by `SELECT ... FOR UPDATE` inside `finalize_document_tx`).
  - Executing the GitHub Actions daily `pg_dump` workflow and performing a live restore test.
  - Playwright Chromium E2E against a live authenticated Supabase backend (no live test project credentials exist yet).
- **Intentionally excluded by design:** government e-invoice IRN generation, e-invoice QR, e-way bill API, SMS/email OTP, direct GST portal filing, automated Storage-object backup inside `pg_dump`.
