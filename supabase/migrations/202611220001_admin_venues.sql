-- Admin-owned catalogue only. Does not read or change shared application tables.
begin;

create table public.admin_venues (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 120),
  city_slug text not null check (char_length(city_slug) <= 80 and city_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  category text not null check (category in ('cafe', 'drinks', 'restaurant')),
  description text not null check (char_length(description) between 5 and 500),
  address text not null check (char_length(address) between 10 and 300),
  thumbnail_url text not null check (char_length(thumbnail_url) <= 2048 and thumbnail_url ~ '^https://[^[:space:]]+$'),
  thumbnail_alt text not null check (char_length(thumbnail_alt) between 3 and 200),
  image_source_url text not null check (char_length(image_source_url) <= 2048 and image_source_url ~ '^https://[^[:space:]]+$'),
  website_url text not null check (char_length(website_url) <= 2048 and website_url ~ '^https://[^[:space:]]+$'),
  verified_on date,
  sort_order integer not null default 0 check (sort_order between 0 and 10000),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index admin_venues_active_city_category_order_idx
  on public.admin_venues (city_slug, category, sort_order, name) where is_active;

create function public.admin_venues_set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
revoke all on function public.admin_venues_set_updated_at() from public, anon, authenticated;
create trigger admin_venues_updated_at before update on public.admin_venues
  for each row execute function public.admin_venues_set_updated_at();

alter table public.admin_venues enable row level security;
revoke all on public.admin_venues from public, anon, authenticated;
grant select on public.admin_venues to authenticated;
grant select, insert, update on public.admin_venues to service_role;
create policy admin_venues_read_active on public.admin_venues
  for select to authenticated using (is_active = true);

comment on table public.admin_venues is 'Admin-owned venue suggestions. Authenticated members can read active rows only; admin writes use the server service role after requireAdmin.';
comment on column public.admin_venues.city_slug is 'Standalone city key, e.g. manchester; deliberately no foreign key to shared cities.';
comment on column public.admin_venues.verified_on is 'Date venue details were checked against the linked official website; not live opening or availability data.';
comment on column public.admin_venues.image_source_url is 'Official source/credit page. Third-party image URLs remain externally hosted and can change.';

-- Official venue websites checked 2026-11-22. Descriptions are catalogue copy.
-- Images are linked from the official websites, not copied into storage.
insert into public.admin_venues
  (id, name, city_slug, category, description, address, thumbnail_url, thumbnail_alt, image_source_url, website_url, verified_on, sort_order)
values
  ('5b2ad178-62da-4f42-9c01-000000000001', 'Federal Café & Bar — Northern Quarter', 'manchester', 'cafe',
   'Coffee and brunch in the Northern Quarter. A daytime option for meeting over a coffee.',
   '9 Nicholas Croft, Northern Quarter, Manchester, M4 1EY, United Kingdom',
   'https://federalcafe.co.uk/cdn/shop/files/Federal_Cafe_Northern_Quarter_Inside.jpg?v=1768304433&width=480',
   'Inside Federal Café in Manchester’s Northern Quarter',
   'https://federalcafe.co.uk/pages/northern-quarter', 'https://federalcafe.co.uk/pages/northern-quarter', '2026-11-22', 10),
  ('5b2ad178-62da-4f42-9c01-000000000002', '200 Degrees — Mosley Street', 'manchester', 'cafe',
   'Coffee near St Peter’s Square and Manchester Art Gallery, with a barista school on site.',
   '75 Mosley Street, Manchester, M2 3HR, United Kingdom',
   'https://200degs.com/cdn/shop/files/Barista_Schools_1.jpg?v=1729858797&width=480',
   '200 Degrees barista school promotional photograph',
   'https://200degs.com/pages/locations/manchester-mosley-street', 'https://200degs.com/pages/locations/manchester-mosley-street', '2026-11-22', 20),
  ('5b2ad178-62da-4f42-9c01-000000000003', 'Port Street Beer House', 'manchester', 'drinks',
   'A Northern Quarter meeting spot for craft beer and real ale.',
   '39–41 Port Street, Manchester, M1 2EQ, United Kingdom',
   'https://www.portstreetbeerhouse.co.uk/app/uploads/2021/09/PSBH-37-593x363.jpg',
   'Port Street Beer House official venue photograph',
   'https://www.portstreetbeerhouse.co.uk/', 'https://www.portstreetbeerhouse.co.uk/', '2026-11-22', 30),
  ('5b2ad178-62da-4f42-9c01-000000000004', 'The Alchemist — Spinningfields', 'manchester', 'drinks',
   'Creative cocktails and all-day dining in Spinningfields.',
   '3 Hardman Street, Spinningfields, Manchester, M3 3HF, United Kingdom',
   'https://a.storyblok.com/f/321600/2048x1366/3d960f3d3d/the-alchemist-spinningfields-cocktail-bar.jpg/m/480x0',
   'The bar at The Alchemist Spinningfields',
   'https://thealchemistbars.com/venues/manchester/spinningfields/', 'https://thealchemistbars.com/venues/manchester/spinningfields/', '2026-11-22', 40),
  ('5b2ad178-62da-4f42-9c01-000000000005', 'Dishoom Manchester', 'manchester', 'restaurant',
   'Bombay-inspired food on Bridge Street, with breakfast, lunch and dinner options.',
   '32 Bridge Street, Manchester, M3 3BT, United Kingdom',
   'https://cdn.sanity.io/images/daku84np/production/c7acdbb09e270483f0313cc72abf81539927fdcd-2560x1693.jpg?w=480&fit=max&auto=format',
   'Dishoom Manchester official restaurant photograph',
   'https://www.dishoom.com/manchester/', 'https://www.dishoom.com/manchester/', '2026-11-22', 50),
  ('5b2ad178-62da-4f42-9c01-000000000006', 'Rudy’s Pizza — Ancoats', 'manchester', 'restaurant',
   'Neapolitan pizza by Cutting Room Square in Ancoats, for a casual lunch or dinner.',
   '9 Cotton Street, Ancoats, Manchester, M4 5BF, United Kingdom',
   'https://assets.rudyspizza.co.uk/content/uploads/2024/04/Ancoats-mobile-header-480x600.jpg',
   'Rudy’s sign and restaurant seating at Ancoats',
   'https://www.rudyspizza.co.uk/location/ancoats/', 'https://www.rudyspizza.co.uk/location/ancoats/', '2026-11-22', 60);

commit;
