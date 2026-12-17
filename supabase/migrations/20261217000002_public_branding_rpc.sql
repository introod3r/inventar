-- Public visual branding RPC for unauthenticated /login screen
-- Exposes ONLY visual branding fields (no PIB, MB, bank account, or internal settings)
CREATE OR REPLACE FUNCTION public.get_public_branding()
RETURNS TABLE (
  name text,
  short_name text,
  logo_url text,
  brand_color text,
  vendor_name text,
  vendor_logo_url text,
  vendor_url text,
  copyright_text text,
  app_version_label text,
  show_vendor_badge boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    cs.name,
    cs.short_name,
    cs.logo_url,
    cs.brand_color,
    cs.vendor_name,
    cs.vendor_logo_url,
    cs.vendor_url,
    cs.copyright_text,
    cs.app_version_label,
    cs.show_vendor_badge
  FROM public.company_settings cs
  WHERE cs.id = 'default'
  LIMIT 1;
$$;

REVOKE EXECUTE ON FUNCTION public.get_public_branding() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_branding() TO anon, authenticated, service_role;
