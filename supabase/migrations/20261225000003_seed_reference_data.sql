-- CCTV Billing Software — Seed Reference Data (No mock business/customer data)

-- Official CBIC GST State & UT codes (01-38 excluding discontinued 25, 28; plus 97 Other Territory).
-- UTGST applies ONLY to Union Territories without legislature: 04, 26, 31, 35, 38.
-- Jammu & Kashmir (01), Delhi (07), and Puducherry (34) have legislatures and charge SGST.
INSERT INTO public.indian_states (code, name, is_ut_without_legislature) VALUES
  ('01', 'Jammu and Kashmir', false),
  ('02', 'Himachal Pradesh', false),
  ('03', 'Punjab', false),
  ('04', 'Chandigarh', true),
  ('05', 'Uttarakhand', false),
  ('06', 'Haryana', false),
  ('07', 'Delhi', false),
  ('08', 'Rajasthan', false),
  ('09', 'Uttar Pradesh', false),
  ('10', 'Bihar', false),
  ('11', 'Sikkim', false),
  ('12', 'Arunachal Pradesh', false),
  ('13', 'Nagaland', false),
  ('14', 'Manipur', false),
  ('15', 'Mizoram', false),
  ('16', 'Tripura', false),
  ('17', 'Meghalaya', false),
  ('18', 'Assam', false),
  ('19', 'West Bengal', false),
  ('20', 'Jharkhand', false),
  ('21', 'Odisha', false),
  ('22', 'Chhattisgarh', false),
  ('23', 'Madhya Pradesh', false),
  ('24', 'Gujarat', false),
  ('26', 'Dadra and Nagar Haveli and Daman and Diu', true),
  ('27', 'Maharashtra', false),
  ('29', 'Karnataka', false),
  ('30', 'Goa', false),
  ('31', 'Lakshadweep', true),
  ('32', 'Kerala', false),
  ('33', 'Tamil Nadu', false),
  ('34', 'Puducherry', false),
  ('35', 'Andaman and Nicobar Islands', true),
  ('36', 'Telangana', false),
  ('37', 'Andhra Pradesh', false),
  ('38', 'Ladakh', true),
  ('97', 'Other Territory', true)
ON CONFLICT (code) DO NOTHING;

-- Editable starter HSN/SAC codes — ALL labelled "confirm with CA"
INSERT INTO public.hsn_sac_codes (code, kind, category, description, default_gst_rate, needs_ca_confirmation, note) VALUES
  ('8525', 'hsn', 'camera', 'CCTV cameras (confirm with CA)', 18.00, true, 'Confirm 4 vs 6/8 digit code with CA.'),
  ('8521', 'hsn', 'dvr_nvr', 'DVR / NVR video recording apparatus (confirm with CA)', 18.00, true, 'Some CAs classify IP NVRs under 8471; confirm with CA.'),
  ('8471', 'hsn', 'hard_disk', 'Hard disks / storage units (confirm with CA)', 18.00, true, 'Confirm exact sub-heading with CA.'),
  ('8544', 'hsn', 'cable', 'CCTV coaxial & CAT6 cables (confirm with CA)', 18.00, true, 'Confirm with CA.'),
  ('8504', 'hsn', 'power_supply', 'SMPS power supplies & adapters (confirm with CA)', 18.00, true, 'Confirm with CA.'),
  ('8528', 'hsn', 'monitor', 'Monitors & display screens (confirm with CA)', 18.00, true, 'Confirm with CA.'),
  ('9987', 'sac', 'installation', 'Installation & AMC heading — choose 6-digit SAC (confirm with CA)', 18.00, true, 'Heading only; enter exact 6-digit SAC such as 998719/998739 after CA confirmation.')
ON CONFLICT (code) DO NOTHING;

-- Empty editable business profile row (no mock business data)
INSERT INTO public.business_settings (id, onboarding_completed)
VALUES (1, false)
ON CONFLICT (id) DO NOTHING;

-- Starter document sequences for FY 26-27 (all <= 16 chars, e.g. INV/26-27/0001 = 14 chars)
INSERT INTO public.document_sequences (doc_type, fy_code, prefix, separator, pad_width, next_no) VALUES
  ('invoice',          '26-27', 'INV', '/', 4, 1),
  ('bill_of_supply',   '26-27', 'BOS', '/', 4, 1),
  ('quotation',        '26-27', 'QT',  '/', 4, 1),
  ('proforma',         '26-27', 'PI',  '/', 4, 1),
  ('credit_note',      '26-27', 'CN',  '/', 4, 1),
  ('debit_note',       '26-27', 'DN',  '/', 4, 1),
  ('delivery_challan', '26-27', 'DC',  '/', 4, 1)
ON CONFLICT (doc_type, fy_code) DO NOTHING;
