-- Radne jedinice (Work Units) + accounting columns for assets (otpisna vrednost, decimalna kolicina)

CREATE TABLE IF NOT EXISTS public.work_units (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  description text,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.work_units ENABLE ROW LEVEL SECURITY;

DROP TRIGGER IF EXISTS set_updated_at ON public.work_units;
CREATE TRIGGER set_updated_at
  BEFORE UPDATE ON public.work_units
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

DROP POLICY IF EXISTS "work_units read authenticated" ON public.work_units;
CREATE POLICY "work_units read authenticated"
  ON public.work_units FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "work_units write managers" ON public.work_units;
CREATE POLICY "work_units write managers"
  ON public.work_units FOR ALL TO authenticated
  USING (public.has_any_role(auth.uid(), ARRAY['admin','warehouse','accounting','director']::public.app_role[]))
  WITH CHECK (public.has_any_role(auth.uid(), ARRAY['admin','warehouse','accounting','director']::public.app_role[]));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.work_units TO authenticated, anon, service_role;

INSERT INTO public.work_units (code, name, description, sort_order) VALUES
  ('003', 'HALA', 'RJ: 003 HALA', 3),
  ('005', 'DIREKCIJA', 'RJ: 005 DIREKCIJA', 5),
  ('007', 'RESTORAN SAJAM', 'RJ: 007 RESTORAN SAJAM', 7),
  ('010', 'MEDIJA CENTAR', 'RJ: 010 MEDIJA CENTAR', 10),
  ('011', 'GRAD', 'RJ: 011 GRAD', 11),
  ('018', 'LICENCE -011', 'RJ: 018 LICENCE -011', 18),
  ('022', 'SPOLJNI PROSTOR', 'RJ: 022 SPOLJNI PROSTOR', 22)
ON CONFLICT (code) DO NOTHING;

ALTER TABLE public.assets
  ADD COLUMN IF NOT EXISTS work_unit_id uuid REFERENCES public.work_units(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS written_off_value numeric(14,2),
  ALTER COLUMN quantity TYPE numeric(12,3) USING quantity::numeric(12,3);

CREATE INDEX IF NOT EXISTS assets_work_unit_id_idx ON public.assets(work_unit_id);

ALTER TABLE public.assets DROP CONSTRAINT IF EXISTS assets_code_key;
DROP INDEX IF EXISTS public.assets_code_key;
CREATE UNIQUE INDEX IF NOT EXISTS assets_work_unit_code_uidx
  ON public.assets (COALESCE(work_unit_id, '00000000-0000-0000-0000-000000000000'::uuid), code);
