-- Phase 1 Stock Audit Improvements:
-- 1) Add work_unit_id scoping to inventories
-- 2) Upgrade inventory_lines quantities to numeric(12,3) to match assets.quantity (supports decimals like meters/liters)

ALTER TABLE public.inventories
  ADD COLUMN IF NOT EXISTS work_unit_id uuid REFERENCES public.work_units(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS inventories_work_unit_id_idx ON public.inventories(work_unit_id);

ALTER TABLE public.inventory_lines
  ALTER COLUMN expected_qty TYPE numeric(12,3) USING expected_qty::numeric(12,3),
  ALTER COLUMN counted_qty TYPE numeric(12,3) USING counted_qty::numeric(12,3);

NOTIFY pgrst, 'reload schema';
