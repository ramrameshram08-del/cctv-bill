-- CCTV Billing Software — Private Storage Buckets & Policies
-- Apply on Supabase (where storage schema exists).

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('business-assets', 'business-assets', false, 2097152, ARRAY['image/png', 'image/jpeg', 'image/webp']),
  ('job-photos', 'job-photos', false, 5242880, ARRAY['image/png', 'image/jpeg', 'image/webp'])
ON CONFLICT (id) DO NOTHING;

CREATE POLICY business_assets_read ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'business-assets' AND public.is_active_user());

CREATE POLICY business_assets_owner_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'business-assets' AND public.is_owner());

CREATE POLICY business_assets_owner_update ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'business-assets' AND public.is_owner())
  WITH CHECK (bucket_id = 'business-assets' AND public.is_owner());

CREATE POLICY business_assets_owner_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'business-assets' AND public.is_owner());

CREATE POLICY job_photos_read ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'job-photos' AND public.is_active_user());

CREATE POLICY job_photos_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'job-photos' AND public.is_active_user());

CREATE POLICY job_photos_owner_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'job-photos' AND public.is_owner());
