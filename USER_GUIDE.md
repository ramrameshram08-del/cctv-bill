# Quick User Guide (Simple English)

## First-Time Setup (Owner only)
1. Open **Settings → Business**. Enter your business name, address, state, GSTIN (or choose *Unregistered*), bank details, UPI ID, and terms. Upload your **Logo** and **Signature**.
2. Open **Settings → HSN / SAC**. Check the starter codes with your CA and edit them if needed.
3. Open **Settings → Number Series**. Review invoice prefixes (default: `INV/26-27/0001`). Numbers automatically reset every **1 April** (example: `INV/27-28/0001`).
4. Open **Settings → Staff**. Create staff logins (email + password of at least 10 characters). Staff cannot see purchase prices, profits, expenses, audit logs, or settings.

---

## Daily Billing (Owner & Staff)
1. Tap **+ New Bill** (laptop shortcut: `Alt + N`).
2. Select a **Customer** (or tap the **+** icon to add one right there).
   - For **GST bills ≥ ₹50,000** to unregistered customers, make sure name, address, and state are filled.
3. Tap **Pick item / kit** to add cameras, DVR/NVR, cable, power supply, installation, or AMC.
   - Picking a **Package/Kit** expands its parts into separate editable lines.
   - Use the **barcode icon** to scan serial numbers with your phone camera.
4. Check the live **Total** panel, then:
   - **No internet?** Tap **Save offline draft**. Drafts stay on your device until you go online.
   - **Internet on?** Tap **Finalise & Get Number**. Double-tapping will **not** create two bills.
5. On the finished bill:
   - Choose a copy label (*Original / Duplicate / Triplicate*).
   - Tap **PDF**, **Print**, or **Share** (sends to WhatsApp on phones).
   - Tap **Record Payment** for Cash, UPI, Bank, Card, or Cheque (part payments supported).

---

## Fixing Mistakes on a Finalised Bill
- Finalised bills **cannot be edited or deleted**.
- **Owner:** open the bill and either **Cancel Invoice** (type a reason; the number is kept and stock returns automatically) or **Issue Credit Note / Debit Note**.

---

## Other Modules
- **Quotations & Proforma:** Create under *Bills & Docs → Quote*. Mark *Accepted/Rejected*, then tap **Convert to Invoice**.
- **Purchases & Stock (Owner only):** Record supplier bills to add stock, input GST, serials, and update purchase cost.
- **Serials & Warranty:** Search or scan a serial number to see its buyer and warranty expiry date.
- **Jobs, AMC & Tickets:** Schedule installs, attach compressed site photos, create AMCs (visits auto-schedule), and close complaints.
- **Reports & GST:** Filter by date and export **CSV** or **Excel**. Share **GSTR-1** and **GSTR-3B** sheets with your CA (*"For review by your CA"*).

---

## Backups & Safety
- Automatic encrypted database backups run **daily** in GitHub Actions (kept 30 days).
- Owner can click **Settings → Download all data** anytime for a full JSON copy.
- Keep your backup passphrase in a password manager and a printed copy in a safe place.
