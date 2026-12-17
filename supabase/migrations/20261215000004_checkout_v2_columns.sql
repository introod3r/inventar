-- Checkout v2: direct client reference, recipient phone, canonical revers_code, and line quantity
ALTER TABLE public.checkouts
  ADD COLUMN IF NOT EXISTS client_id uuid REFERENCES public.clients(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS recipient_phone text,
  ADD COLUMN IF NOT EXISTS revers_code text,
  ADD COLUMN IF NOT EXISTS quantity integer NOT NULL DEFAULT 1;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'checkouts_quantity_positive'
  ) THEN
    ALTER TABLE public.checkouts
      ADD CONSTRAINT checkouts_quantity_positive CHECK (quantity >= 1);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS checkouts_client_id_idx ON public.checkouts(client_id);
CREATE INDEX IF NOT EXISTS checkouts_revers_code_idx ON public.checkouts(revers_code);

-- Backfill revers_code for existing checkouts so scanning REV-... works uniformly
UPDATE public.checkouts
SET revers_code = 'REV-' || UPPER(
  CASE
    WHEN signature_path LIKE '%group-%' THEN SPLIT_PART(SPLIT_PART(signature_path, 'group-', 2), '/', 1)
    ELSE LEFT(id::text, 8)
  END
)
WHERE revers_code IS NULL;

NOTIFY pgrst, 'reload schema';
