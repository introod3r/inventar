-- Helper function required by role_permissions RLS policy
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = auth.uid() AND role = 'admin'
  );
$$;

REVOKE EXECUTE ON FUNCTION public.is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated, service_role;

-- Role permissions table and policies (from supabase_role_permissions.sql)
CREATE TABLE IF NOT EXISTS public.role_permissions (
  role TEXT NOT NULL,
  permission_key TEXT NOT NULL,
  enabled BOOLEAN DEFAULT true,
  PRIMARY KEY (role, permission_key)
);

ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins manage role permissions" ON public.role_permissions;
CREATE POLICY "Admins manage role permissions" ON public.role_permissions
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Everyone reads role permissions" ON public.role_permissions;
CREATE POLICY "Everyone reads role permissions" ON public.role_permissions
  FOR SELECT TO authenticated
  USING (true);

INSERT INTO public.role_permissions (role, permission_key, enabled)
VALUES
  ('admin', 'manage_assets', true),
  ('admin', 'manage_events', true),
  ('admin', 'checkout', true),
  ('admin', 'service', true),
  ('admin', 'inventory', true),
  ('admin', 'admin', true),
  ('admin', 'view_finance', true)
ON CONFLICT DO NOTHING;

-- Additional columns used by src/features/company/use-company-settings.ts
ALTER TABLE public.company_settings
  ADD COLUMN IF NOT EXISTS thermal_printer_enabled boolean DEFAULT true,
  ADD COLUMN IF NOT EXISTS thermal_roll_width integer DEFAULT 80,
  ADD COLUMN IF NOT EXISTS thermal_label_size text DEFAULT '50x30',
  ADD COLUMN IF NOT EXISTS thermal_connection_mode text DEFAULT 'browser',
  ADD COLUMN IF NOT EXISTS thermal_autocut boolean DEFAULT true,
  ADD COLUMN IF NOT EXISTS thermal_darkness integer DEFAULT 10,
  ADD COLUMN IF NOT EXISTS vendor_name text DEFAULT 'Introod3r',
  ADD COLUMN IF NOT EXISTS vendor_logo_url text,
  ADD COLUMN IF NOT EXISTS vendor_url text DEFAULT 'https://introod3r.com',
  ADD COLUMN IF NOT EXISTS vendor_support_email text DEFAULT 'support@introod3r.com',
  ADD COLUMN IF NOT EXISTS vendor_support_phone text DEFAULT '+381 11 123 4567',
  ADD COLUMN IF NOT EXISTS copyright_text text DEFAULT '© 2026 Introod3r. Sva prava zadržana.',
  ADD COLUMN IF NOT EXISTS app_version_label text DEFAULT 'Inventar Enterprise v2.6',
  ADD COLUMN IF NOT EXISTS show_vendor_badge boolean DEFAULT true,
  ADD COLUMN IF NOT EXISTS show_vendor_on_pdf boolean DEFAULT true;

-- Public storage bucket for company & vendor logos
INSERT INTO storage.buckets (id, name, public)
VALUES ('company-assets', 'company-assets', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "company-assets read public" ON storage.objects;
CREATE POLICY "company-assets read public" ON storage.objects
  FOR SELECT USING (bucket_id = 'company-assets');

DROP POLICY IF EXISTS "company-assets write admin" ON storage.objects;
CREATE POLICY "company-assets write admin" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'company-assets'
    AND public.has_any_role(auth.uid(), ARRAY['admin', 'director']::public.app_role[])
  );

DROP POLICY IF EXISTS "company-assets update admin" ON storage.objects;
CREATE POLICY "company-assets update admin" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'company-assets'
    AND public.has_any_role(auth.uid(), ARRAY['admin', 'director']::public.app_role[])
  );

DROP POLICY IF EXISTS "company-assets delete admin" ON storage.objects;
CREATE POLICY "company-assets delete admin" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'company-assets'
    AND public.has_any_role(auth.uid(), ARRAY['admin', 'director']::public.app_role[])
  );
