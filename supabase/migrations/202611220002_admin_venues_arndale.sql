-- Additional admin-owned suggestions around Arndale, Corn Exchange and Printworks.
-- Apply after 202611220001_admin_venues.sql. No shared application tables touched.
begin;

insert into public.admin_venues
  (id, name, city_slug, category, description, address, thumbnail_url, thumbnail_alt, image_source_url, website_url, verified_on, sort_order)
values
  ('5b2ad178-62da-4f42-9c01-000000000007', 'Banyan — Corn Exchange', 'manchester', 'drinks',
   'Cocktails and all-day food at the Corn Exchange, beside Exchange Square and Manchester Arndale.',
   'Unit 4, The Corn Exchange, Exchange Square, Manchester, M4 3TR, United Kingdom',
   'https://cdn.prod.website-files.com/681a1439a62250d97ad1b587/681b62bda130ad86661864b2__DSC0288-p-500.jpg',
   'Banyan Corn Exchange venue photograph',
   'https://www.cornexchangemanchester.co.uk/venue/banyan', 'https://www.banyanbar.co.uk/bars/manchester-corn-exchange', '2026-11-22', 70),
  ('5b2ad178-62da-4f42-9c01-000000000008', 'MALA — Secret Garden', 'manchester', 'drinks',
   'A garden-style Northern Quarter spot for drinks and street food on Dale Street, near the Arndale area.',
   '8 Dale Street, Manchester, M1 1JA, United Kingdom',
   'https://offloadmedia.feverup.com/secretmanchester.com/wp-content/uploads/2021/08/26060725/238414097_128036116214966_3059296321599517051_n.jpg',
   'MALA Secret Garden promotional photograph, credited to Mala MCR by Secret Manchester',
   'https://secretmanchester.com/mala-secret-garden/', 'https://www.instagram.com/mala_mcr/', '2026-11-22', 80),
  ('5b2ad178-62da-4f42-9c01-000000000009', 'The Washhouse', 'manchester', 'drinks',
   'A hidden cocktail bar behind a launderette-style entrance on Shudehill, near Manchester Arndale. Advance online booking required; over 18s only.',
   '19 Shudehill, Manchester, M4 2AF, United Kingdom',
   'https://www.washhousemcr.com/wp-content/uploads/2021/09/Home.jpg',
   'The Washhouse official promotional photograph',
   'https://www.washhousemcr.com/', 'https://www.washhousemcr.com/', '2026-11-22', 90),
  ('5b2ad178-62da-4f42-9c01-000000000010', 'The Bierkeller — Printworks', 'manchester', 'drinks',
   'A lively Bavarian beer hall and sports bar at Printworks, beside the Arndale area. Best for a social drinks meetup.',
   'The Printworks, Withy Grove, Manchester, M4 2BS, United Kingdom',
   'https://thebierkeller.com/wp-content/uploads/2024/11/LSP_BKLR_MCR_32C6A7656-1-scaled.jpg',
   'The Bierkeller Manchester official venue photograph',
   'https://thebierkeller.com/manchester/', 'https://thebierkeller.com/manchester/', '2026-11-22', 100),
  ('5b2ad178-62da-4f42-9c01-000000000011', 'Cosy Club — Corn Exchange', 'manchester', 'restaurant',
   'All-day dining and cocktails in the Corn Exchange, next to Exchange Square and close to Manchester Arndale.',
   'Corn Exchange, 37 Hanging Ditch, Manchester, M4 3TR, United Kingdom',
   'https://bunny-wp-pullzone-ajqhwq9dyt.b-cdn.net/wp-content/uploads/2025/05/383A0718_HR-1-min-scaled.jpg',
   'Lounge seating inside Cosy Club Manchester',
   'https://cosyclub.co.uk/location/manchester/', 'https://cosyclub.co.uk/location/manchester/', '2026-11-22', 110)
on conflict (id) do nothing;

commit;
