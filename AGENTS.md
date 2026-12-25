# AGENTS.md — CCTV Billing Software Rules

These rules are mandatory in every session and must never be broken.

## 1. Zero-Cost Rule
- Everything must be free to build and run: no paid service, paid API, paid library, time-limited trial, or anything requiring a bank card.
- If something cannot be done free, stop and tell the user.
- Free-tier targets: Supabase Free (2 active projects: test & live), Cloudflare Pages Free (`pages.dev`), GitHub Free (private repo, Actions within free monthly allowance).

## 2. Money & Tax Correctness
- **Never** store or calculate money with floating point. Use Postgres `numeric` and `decimal.js` (`ROUND_HALF_UP`).
- **One** pure TypeScript GST calculation module (`supabase/functions/_shared/gst/`) with zero Node/DOM dependencies, unit tested, used by both browser preview (`@gst/*` alias) and Supabase Edge Functions on save/finalise.
- Invoice numbers are assigned **only on the server**, inside the same database transaction (`SELECT ... FOR UPDATE` on `document_sequences`) that saves the invoice and moves stock.
- Number format: max 16 chars matching `^[A-Za-z0-9/-]{1,16}$`, consecutive and unique per `(doc_type, fy_code)` (FY: 1 April – 31 March). Cancelled numbers are never reused.
- A finalised invoice (or tax document) **cannot be edited or deleted**. Corrections are made only via cancellation with a reason (Owner only) or Credit/Debit Notes.
- Every finalised document keeps immutable JSONB snapshots of the business, customer, site, items, HSN/SAC, price, and tax rate as they were on that day.
- Never generate or imitate an IRN, e-invoice QR code, or e-way bill number.

## 3. Security & Roles
- Row Level Security (RLS) on **every** table. Revoke all direct table access from `anon`.
- **No** secret or `service_role` key in browser code (`VITE_*` vars are public only).
- Enforce **Owner vs Staff** in the database, not just in UI:
  - Purchase prices live in owner-only `product_costs` (separate table from `products`) because Postgres RLS filters rows, not columns.
  - Staff cannot read `product_costs`, `purchases`, `purchase_lines`, `audit_logs`, profit reports, or cancel invoices, change GST/business settings, or manage users.
- Keep an append-only `audit_logs` record of creations, edits, cancellations, payments, settings edits, and staff changes.
- Auth is email + password only (no SMS/email OTP). Owner creates/resets staff accounts via the `manage-staff` Edge Function.

## 4. Workflow & Defaults
- Work one phase at a time. Change only files needed for the current phase. Keep explanations short.
- No dead buttons, no mock data in real screens, no hidden TODOs. If something cannot be built, say so explicitly.
- After each phase: run automated tests + typecheck + build, check browser views at **1440 px** and **375 px**, fix issues found, give a short walkthrough, and stop for user approval.
- Dates displayed as `DD/MM/YYYY`; currency with Indian digit grouping (`₹1,23,456.00`).
- Confirmed defaults (override in Business Settings; confirm tax codes with CA):
  - Rule 46(e) unregistered `>= ₹50,000` check: total invoice value incl. GST (configurable switch to taxable value).
  - Tax-inclusive bill-level discount: applies to gross amount before back-calculating taxable value; ₹0.01 remainder absorbed on last line; `ROUND_HALF_UP`.
  - Labour & transport charges: regular service lines with configurable SAC & GST rate (18% default).
  - E-way bill reminder: separate configurable thresholds (default inter-state `₹50,000`, intra-state `₹50,000`), comparing goods value incl. GST (excluding pure service lines).
  - GST slabs: `0, 5, 18, 40` + custom (default `18`). Legacy `12%`, `28%`, `3%` available via custom.
  - Regular dealer issuing 0%/exempt-only bill: titled `Bill of Supply`.
  - Reverse Charge: printed flag (`Yes`/`No`, default `No`); if `Yes`, GST is excluded from customer payable balance.
  - Expenses & Credit/Debit Notes: Owner-only by default (Delivery Challans allowed for Staff).
  - UTGST states (no legislature): Chandigarh (`04`), Dadra & Nagar Haveli and Daman & Diu (`26`), Ladakh (`38`), Lakshadweep (`31`), Andaman & Nicobar (`35`). Delhi (`07`), Puducherry (`34`), J&K (`01`) use SGST.
  - Backup encryption: `gpg` symmetric AES-256 on Ubuntu GitHub Actions runner; passphrase kept offline (never in Git or `.env`).
  - Seed HSN/SAC codes labelled `"confirm with CA"`; GST reports labelled `"For review by your CA"`.

## 5. Verification Honesty
- Report only what actually ran and passed. State explicitly what could not be verified locally (e.g. live Supabase Edge Function deploy, real Android/iPhone PDF viewer).
