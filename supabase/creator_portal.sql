-- Pownce Pins creator portal (v2).
-- Run the whole file in Supabase > SQL Editor. Safe to run more than once.
--
-- Creators sign in with Supabase Auth. Everything below is read and written
-- only by the site's Netlify functions (service-role key): RLS is on with no
-- policies, so browsers can't read these tables directly.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Creators (existing table, extended)
-- ---------------------------------------------------------------------------
create table if not exists public.creators (
  id uuid primary key default gen_random_uuid(),
  creator_id text not null unique,
  name text not null,
  email text not null unique,
  royalty_rate numeric(7,4) not null default 0.1000 check (royalty_rate >= 0 and royalty_rate <= 1),
  created_at timestamptz not null default now()
);

alter table public.creators add column if not exists user_id uuid references auth.users(id) on delete set null;
alter table public.creators add column if not exists paypal_email text;
alter table public.creators add column if not exists paypal_email_updated_at timestamptz;
alter table public.creators add column if not exists tax_form_status text not null default 'missing';
alter table public.creators add column if not exists joined_at timestamptz;

-- Royalties are a flat dollar amount per pin sold (royalty_rate is no longer used).
alter table public.creators add column if not exists royalty_per_pin numeric(10,2) not null default 0;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'creators_royalty_per_pin_check') then
    alter table public.creators add constraint creators_royalty_per_pin_check check (royalty_per_pin >= 0);
  end if;
end $$;

-- Old portal stored its own password hashes; Supabase Auth handles that now.
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'creators' and column_name = 'password_hash') then
    alter table public.creators alter column password_hash drop not null;
  end if;
end $$;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'creators_tax_form_status_check') then
    alter table public.creators add constraint creators_tax_form_status_check
      check (tax_form_status in ('missing', 'received', 'verified'));
  end if;
end $$;

create unique index if not exists creators_user_id_unique on public.creators(user_id) where user_id is not null;

-- ---------------------------------------------------------------------------
-- Which Shopify products belong to which creator
-- ---------------------------------------------------------------------------
create table if not exists public.creator_pins (
  id uuid primary key default gen_random_uuid(),
  creator_id text not null references public.creators(creator_id) on delete cascade,
  shopify_product_id text not null unique,   -- numeric Shopify product id, e.g. '9328958701730'
  site_product_id text,                      -- id in script.js, e.g. 'p004'
  title text not null,
  image_url text,
  royalty_rate numeric(7,4) check (royalty_rate is null or (royalty_rate >= 0 and royalty_rate <= 1)), -- unused (old % model)
  created_at timestamptz not null default now()
);
create index if not exists creator_pins_creator_idx on public.creator_pins(creator_id);
alter table public.creator_pins add column if not exists royalty_per_pin numeric(10,2) check (royalty_per_pin is null or royalty_per_pin >= 0); -- null = creator's default

-- ---------------------------------------------------------------------------
-- One-time invite links
-- ---------------------------------------------------------------------------
create table if not exists public.creator_invites (
  id uuid primary key default gen_random_uuid(),
  creator_id text not null references public.creators(creator_id) on delete cascade,
  token_hash text not null unique,           -- sha256 of the token; the token itself is never stored
  expires_at timestamptz not null,
  used_at timestamptz,
  used_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Sales ledger: one row per Shopify order line for a creator's pin
-- ---------------------------------------------------------------------------
create table if not exists public.creator_sales (
  id uuid primary key default gen_random_uuid(),
  creator_id text not null references public.creators(creator_id) on delete cascade,
  shopify_order_id text not null,
  order_name text,                           -- e.g. '#1002'
  shopify_line_item_id text not null unique,
  shopify_product_id text not null,
  pin_title text not null,
  quantity integer not null check (quantity > 0),
  unit_price numeric(12,2) not null,
  discount numeric(12,2) not null default 0,
  net_sales numeric(12,2) not null,          -- unit_price * quantity - discount (no tax or shipping)
  refunded_quantity integer not null default 0,
  refunded_amount numeric(12,2) not null default 0,
  royalty_rate numeric(7,4),                 -- unused (old % model)
  royalty_amount numeric(12,2) not null,     -- royalty_per_pin * (quantity - refunded_quantity)
  is_preorder boolean not null default false,
  is_test boolean not null default false,
  ordered_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.creator_sales alter column royalty_rate drop not null;
alter table public.creator_sales add column if not exists royalty_per_pin numeric(10,2); -- amount per pin at the time of sale
create index if not exists creator_sales_creator_idx on public.creator_sales(creator_id, ordered_at desc);

create table if not exists public.creator_sale_refunds (
  id uuid primary key default gen_random_uuid(),
  shopify_refund_line_item_id text not null unique,
  sale_id uuid not null references public.creator_sales(id) on delete cascade,
  quantity integer not null default 0,
  amount numeric(12,2) not null default 0,
  refunded_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Payouts you've sent (add a row after each PayPal payout)
-- ---------------------------------------------------------------------------
create table if not exists public.creator_payouts (
  id uuid primary key default gen_random_uuid(),
  creator_id text not null references public.creators(creator_id) on delete cascade,
  amount numeric(12,2) not null check (amount > 0),
  method text not null default 'paypal',
  reference text,                            -- PayPal transaction id
  period_label text,                         -- e.g. 'December 2026'
  paid_at timestamptz not null default now(),
  note text
);
create index if not exists creator_payouts_creator_idx on public.creator_payouts(creator_id, paid_at desc);

-- History of payout email changes, so a hijacked account can't quietly redirect money.
create table if not exists public.creator_settings_log (
  id uuid primary key default gen_random_uuid(),
  creator_id text not null references public.creators(creator_id) on delete cascade,
  field text not null,
  old_value text,
  new_value text,
  changed_by uuid,
  changed_at timestamptz not null default now()
);

alter table public.creators enable row level security;
alter table public.creator_pins enable row level security;
alter table public.creator_invites enable row level security;
alter table public.creator_sales enable row level security;
alter table public.creator_sale_refunds enable row level security;
alter table public.creator_payouts enable row level security;
alter table public.creator_settings_log enable row level security;

-- ---------------------------------------------------------------------------
-- Admin helpers (run from the SQL Editor; not callable from browsers)
-- ---------------------------------------------------------------------------

-- Creates (or updates) a creator and returns a one-time signup link, valid 14 days.
--   select public.create_creator_invite('rachel', 'Rachel', 'rachel@example.com', 2.00);
-- The last value is their royalty in dollars per pin sold (leave it out to keep the current amount).
drop function if exists public.create_creator_invite(text, text, text, numeric);
create function public.create_creator_invite(
  p_creator_id text,
  p_name text,
  p_email text,
  p_royalty_per_pin numeric default null
) returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_token text := encode(gen_random_bytes(24), 'hex');
begin
  insert into public.creators (creator_id, name, email, royalty_per_pin)
  values (p_creator_id, p_name, lower(trim(p_email)), coalesce(p_royalty_per_pin, 0))
  on conflict (creator_id) do update
    set name = excluded.name,
        email = excluded.email,
        royalty_per_pin = coalesce(p_royalty_per_pin, public.creators.royalty_per_pin);

  -- A new link replaces any unused older ones.
  delete from public.creator_invites where creator_id = p_creator_id and used_at is null;

  insert into public.creator_invites (creator_id, token_hash, expires_at)
  values (p_creator_id, encode(digest(v_token, 'sha256'), 'hex'), now() + interval '14 days');

  return 'https://powncepins.netlify.app/creator-join.html?invite=' || v_token;
end;
$$;

-- Links a Shopify product to a creator.
--   select public.assign_creator_pin('rachel', '10426170474658', 'p003', 'Salem Character Pin', 'https://powncepins.netlify.app/assets/pins/salem.png');
-- Add a dollar amount as the 6th value to pay a different royalty for this one pin.
drop function if exists public.assign_creator_pin(text, text, text, text, text, numeric);
create function public.assign_creator_pin(
  p_creator_id text,
  p_shopify_product_id text,
  p_site_product_id text,
  p_title text,
  p_image_url text default null,
  p_royalty_per_pin numeric default null
) returns void
language sql
security definer
set search_path = public
as $$
  insert into public.creator_pins (creator_id, shopify_product_id, site_product_id, title, image_url, royalty_per_pin)
  values (p_creator_id, p_shopify_product_id, p_site_product_id, p_title, p_image_url, p_royalty_per_pin)
  on conflict (shopify_product_id) do update
    set creator_id = excluded.creator_id, site_product_id = excluded.site_product_id,
        title = excluded.title, image_url = excluded.image_url, royalty_per_pin = excluded.royalty_per_pin;
$$;

-- Records a payout you sent.
--   select public.record_creator_payout('rachel', 42.50, 'PAYPAL-TXN-ID', 'December 2026');
create or replace function public.record_creator_payout(
  p_creator_id text,
  p_amount numeric,
  p_reference text default null,
  p_period_label text default null
) returns void
language sql
security definer
set search_path = public
as $$
  insert into public.creator_payouts (creator_id, amount, reference, period_label)
  values (p_creator_id, p_amount, p_reference, p_period_label);
$$;

revoke all on function public.create_creator_invite(text, text, text, numeric) from public, anon, authenticated;
revoke all on function public.assign_creator_pin(text, text, text, text, text, numeric) from public, anon, authenticated;
revoke all on function public.record_creator_payout(text, numeric, text, text) from public, anon, authenticated;

-- Storefront account menu: shows the "Creator Portal" link to linked creators.
create or replace function public.get_my_creator_profile()
returns table (creator_id text, name text)
language sql
stable
security definer
set search_path = public
as $$
  select c.creator_id, c.name from public.creators c where c.user_id = auth.uid() limit 1;
$$;
revoke all on function public.get_my_creator_profile() from public;
grant execute on function public.get_my_creator_profile() to authenticated;

notify pgrst, 'reload schema';
