-- Minimal local development seed data (categories & warehouse locations)
-- Note: The very first user who registers via /login automatically receives the 'admin' role.

INSERT INTO public.categories (id, name, icon) VALUES
  ('11111111-1111-1111-1111-111111111101', 'Audio oprema', 'volume-2'),
  ('11111111-1111-1111-1111-111111111102', 'Video i projekcija', 'video'),
  ('11111111-1111-1111-1111-111111111103', 'Rasveta', 'lightbulb'),
  ('11111111-1111-1111-1111-111111111104', 'Kablovi i napajanje', 'cable'),
  ('11111111-1111-1111-1111-111111111105', 'Bina i konstrukcija', 'layers')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.locations (id, name, type, address) VALUES
  ('22222222-2222-2222-2222-222222222201', 'Glavni magacin', 'warehouse', 'Beograd'),
  ('22222222-2222-2222-2222-222222222202', 'Kombi 1 (BG-001-AA)', 'vehicle', NULL),
  ('22222222-2222-2222-2222-222222222203', 'Servisna radionica', 'sector', 'Beograd')
ON CONFLICT (id) DO NOTHING;
