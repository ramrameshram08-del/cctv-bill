# CCTV Billing Software: Build Prompt for Antigravity

Prepared for Ramprasad · 25 December 2026

## 1. Your role and how to work

You are a senior full-stack engineer and product designer who knows Indian GST billing. Build, from an empty folder, a production-grade billing app for a CCTV sales, installation and maintenance business in India. It will hold real money and tax records, so correctness matters more than speed.

1. Use Planning mode. Before writing code, produce an implementation plan (architecture, database schema, screen list, tasks per phase, risks) and wait for my approval.
2. Create `AGENTS.md` in the project root containing the rules in section 2, and follow it in every session.
3. Build in the phases in section 11. After each phase, run the tests, check the app in the browser at 1440 px and 375 px widths, fix what you find, show me a short walkthrough and stop until I approve.
4. No dead buttons, no mock data in real screens, no hidden TODOs. If something cannot be built, say so.
5. If a GST rule here is unclear or looks wrong, ask me. Do not guess.
6. Use the installed Gravitas skills.
7. My AI quota is limited: work on one phase at a time, change only the files that need it and keep explanations short.

## 2. Rules that must never be broken

- Everything must be free to build and run: no paid service, paid API, paid library, time-limited trial or anything that needs a bank card. If something cannot be done free, stop and tell me.
- Never store or calculate money with floating point. Use Postgres `numeric` and `decimal.js`.
- One GST calculation module in pure TypeScript, unit tested, used by both the screen preview and the server when saving.
- Invoice numbers are assigned only on the server, in the same database transaction that saves the invoice and moves stock.
- A finalised invoice cannot be edited or deleted. Corrections are made by cancelling with a reason or by a credit or debit note.
- Each invoice keeps a snapshot of the business, customer, item, HSN/SAC, price and tax rate as they were on that day.
- Row Level Security on every table. No secret or service-role key in browser code.
- Never generate or imitate an IRN, e-invoice QR code or e-way bill number.

## 3. Tech stack

- React, TypeScript (strict), Vite, Tailwind CSS, shadcn/ui
- Installable PWA (`vite-plugin-pwa`) for Windows, Android and iPhone, with no app store
- Supabase Free plan: Postgres, Auth, Storage, Realtime, Edge Functions
- TanStack Query, React Hook Form, Zod
- PDF with `@react-pdf/renderer` and an embedded font that includes the ₹ symbol, such as Noto Sans
- Barcode scanning and UPI QR codes with free open-source libraries, such as `@zxing/browser` and `qrcode`
- Vitest for unit tests, Playwright for end-to-end tests
- Frontend hosting on the Cloudflare Pages free plan with its free `pages.dev` address (not Vercel Hobby, which is for non-commercial use)
- A private GitHub repository, with GitHub Actions inside the free allowance

Use current stable versions and pin them. Before relying on a service, check that its current free plan allows business use.

## 4. Laptop and mobile together

- One codebase and one database. The same business can be used on a laptop and phones at the same time, and changes appear on other devices without a refresh.
- When offline, the app still opens, cached customers and items are visible and drafts can be saved. Finalising an invoice needs internet so numbers never clash. Show online or offline status clearly.
- Two devices saving at once must get different consecutive numbers. A double tap on Save must not create two invoices (use an idempotency key).

## 5. Users and roles

- **Owner:** full access.
- **Staff:** quotations, invoices, payments, customers and jobs. Staff cannot see purchase prices or profit, cancel invoices, change GST settings or manage users. Enforce this in the database, not only in the screens.
- Keep an audit log of creations, changes, cancellations, payments and settings edits.
- Sign in with email and password. The owner creates and resets staff accounts through an Edge Function. No SMS or email OTP.

## 6. Modules

### Business setup

Legal and trade name, address, state and state code, GSTIN, PAN, logo, signature image, bank details, UPI ID, terms, number series, GST registration type (Regular, Composition, Unregistered) and turnover band (up to or above ₹5 crore). All editable, nothing hard-coded.

### Customers

Business (B2B) and consumer (B2C) customers, mobile, email, billing address, several installation sites each, GSTIN format and check-digit validation, state filled from GSTIN, ledger and outstanding balance.

### Products and services

Categories (camera, DVR/NVR, hard disk, cable, power supply, monitor, accessory, installation, AMC), brand, model, HSN/SAC, unit (Nos, Mtr, Box, Job), selling price with or without tax, purchase price, GST rate, stock, low-stock level, serial-number tracking and warranty months. Packages such as a 4-camera kit expand into separate editable lines. CSV and Excel import and export.

### Quotations and proforma invoices

Create, download, share, set validity, revise, mark accepted or rejected, and convert to an invoice in one tap.

### Invoices and payments

Tax Invoice or Bill of Supply, item search as you type, quantity, rate, line and bill discounts, labour and transport charges, serial numbers. Cash, UPI, bank, card and cheque payments, part payments and advances. Statuses: Draft, Unpaid, Partly paid, Paid, Overdue, Cancelled. Duplicate an old invoice.

### Credit notes, debit notes and delivery challans

Each linked to its source document, with correct effect on tax, balance and stock.

### Purchases and inventory

Suppliers, purchase bills with input GST, automatic stock movement, returns and adjustments. Track each serial number from purchase to customer. Scan serial barcodes with the phone camera.

### Installation, warranty and AMC

Jobs with site, technician, date, status and photos. Warranty expiry per serial number. Annual maintenance contracts with visit schedule, renewal reminders and complaint tickets.

### Expenses and dashboard

Expense entry by category. Dashboard with today’s and this month’s sales, collections, outstanding amounts, GST collected, low stock, pending jobs and AMCs due.

## 7. GST rules

### Calculation

- Place of supply in the business’s own state: CGST and SGST at half the rate each (UTGST in Union Territories without a legislature). Otherwise IGST.
- Default place of supply: the installation site’s state when goods are installed there, the business’s state for counter sales, otherwise the customer’s state. Always editable.
- GST rate choices per item: 0, 5, 18, 40 and custom, default 18. Keep the rate on each invoice line.
- Discounts apply before tax. Spread a bill-level discount across lines by value.
- Tax-inclusive prices: taxable value = amount × 100 / (100 + rate).
- Round taxable value and each tax amount to 2 decimals per line. Round the grand total to the nearest rupee and show a Round Off line.
- Show a tax summary by HSN/SAC and rate.

### Invoice compliance (CGST Rule 46)

- Invoice number: up to 16 characters using letters, digits, `-` and `/`, consecutive and unique within the financial year (1 April to 31 March). Example: `INV/26-27/0001`.
- HSN/SAC digits: turnover up to ₹5 crore needs 4 digits on B2B invoices (optional on B2C). Above ₹5 crore needs 6 digits on all invoices.
- Unregistered customer with value of ₹50,000 or more: name, address, delivery address, state name and state code are compulsory.
- Composition dealer: Bill of Supply with no tax shown, printed with “Composition taxable person, not eligible to collect tax on supplies”. Unregistered business: no GSTIN and no GST.
- Print Reverse Charge: Yes or No (default No).
- Turnover above ₹5 crore: warn that government e-invoicing is compulsory and this version does not do it.
- Show an e-way bill reminder when goods value crosses a configurable limit (default ₹50,000).

### Starting codes

Seed these as editable values labelled “confirm with CA”: cameras 8525, DVR/NVR 8521, hard disks 8471, cables 8544, power supplies 8504, monitors 8528. For installation and AMC use a SAC under heading 9987, with the owner choosing the 6-digit code.

## 8. Invoice PDF

A clean A4 layout that also prints well in black and white:

- Logo, business details and GSTIN, document title, number, date and due date
- Bill To, installation site, place of supply with state code, reverse charge
- Lines: serial number of row, description with device serials and warranty, HSN/SAC, quantity, unit, rate, discount, taxable value, tax rates and amounts, total
- HSN summary, round off, grand total, amount in words using lakh and crore, paid and balance
- Bank details, UPI QR code for the balance due, terms, authorised signatory
- Copy labels: Original for Recipient, Duplicate for Transporter, Triplicate for Supplier (services: Original and Duplicate)

Repeat table headings on new pages and wrap long names. Support download, print and the phone share sheet (WhatsApp). Name files like `INV-26-27-0001_CustomerName.pdf`. Watermark cancelled invoices.

## 9. Reports

Date filters and Excel or CSV export for:

- Sales register, purchase register, payments, outstanding with ageing
- GSTR-1 helper: B2B, B2C large (inter-state above ₹1 lakh), B2C others, credit and debit notes, HSN summary split B2B and B2C, documents issued including cancelled
- GSTR-3B helper: output tax and input tax
- Stock, serial numbers, warranty, expenses, profit

Label GST reports “For review by your CA”. The app does not file returns.

## 10. User experience

- Target: a new staff member can make a bill in under a minute without training.
- Mobile: bottom bar (Home, Bills, large New Bill button, Customers, More), line items as cards, number keypads, touch targets of at least 44 px, total always visible.
- Laptop: sidebar, table-style entry, keyboard flow (Alt+N new bill, Enter adds a line, Ctrl+S saves), live invoice preview beside the form.
- Global search by invoice number, customer, mobile or serial number.
- Add a customer or item without leaving the bill. Autosave drafts.
- Calm modern design, one accent colour, light and dark themes, Indian digit grouping (₹1,23,456.00), dates as DD/MM/YYYY.
- Every screen needs empty, loading and error states, plain-language messages and confirmation before risky actions. Good contrast and labelled controls.

## 11. Build phases

1. Project, database schema and security, login, roles, business settings, app shell, PWA
2. Customers, products, services, CSV import
3. GST module with tests, invoice screen, numbering, PDF, payments, daily backup job, then deploy a test version
4. Quotations, credit and debit notes, delivery challans
5. Purchases, inventory, serial numbers
6. Jobs, warranty, AMC, expenses
7. Reports and dashboard
8. Security review, end-to-end tests, backups, production deployment, user guide

## 12. Acceptance tests

All must pass as automated tests. Rates are 18% and prices exclude tax unless stated.

| Case | Expected result |
| --- | --- |
| Same state: 4 cameras at ₹1,500, 1 DVR at ₹3,500, installation ₹2,000 | Taxable 11,500; CGST 1,035; SGST 1,035; total 13,570 |
| Same bill, another state | IGST 2,070; total 13,570 |
| 10 units at ₹1,250 with 10% discount, same state | Taxable 11,250; CGST 1,012.50; SGST 1,012.50; total 13,275 |
| One item at ₹1,999 including tax, same state | Taxable 1,694.07; CGST 152.47; SGST 152.47; round off −0.01; total 1,999 |
| Two devices save at the same moment | Two consecutive numbers, no duplicate |
| First invoice on 1 April 2027 | New 27-28 series |
| Staff requests purchase price directly from the API | Denied |
| Unregistered customer, ₹60,000, no address | Saving is blocked with a clear message |
| PDF opened on Android and iPhone | ₹ symbol and layout display correctly |

## 13. Deployment and handover

- Separate test and live Supabase projects on the free plan, database migrations in the repository, `.env.example`.
- The free plan has no automatic backups and pauses idle projects. Add a daily GitHub Actions job that dumps the database with `pg_dump` through the session pooler connection (GitHub runners need IPv4), encrypts it and keeps it as a workflow artifact for 30 days. The job also gives the project daily activity. Tell me where to keep a copy of the encryption passphrase.
- Add an owner button to download all data, and test one restore before real use.
- Compress photos before upload, and show the owner how much free database and storage space is used.
- Deliver a README, setup steps, a one-page user guide in simple English and an honest list of anything unfinished.

Start now: give me the implementation plan and your questions.
