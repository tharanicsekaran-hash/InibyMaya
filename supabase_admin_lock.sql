-- INIBYMAYA - ADMIN LOCK
-- Run the whole file in the Supabase SQL Editor. It is safe to run again.
--
-- Before this, anyone holding the site's public key could read every order and
-- customer and change products, prices and settings. After it:
--   visitors   read the shop only
--   customers  read and place their own orders, and cancel before shipping
--   admins     manage everything
--
-- NOTE: it replaces ALL existing access rules on the seven tables listed below.

begin;

-- 1. Who is an admin. Deliberately has no access rules: the website can't read or edit it.
create table if not exists public.admin_users (
  user_id uuid primary key references auth.users on delete cascade
);
alter table public.admin_users enable row level security;
revoke all on public.admin_users from anon, authenticated;

-- Add existing, email-confirmed accounts. To add someone later, have them sign up
-- on the website first, then run this statement again with their email.
insert into public.admin_users (user_id)
select id from auth.users
where lower(email) in ('inibymaya@gmail.com', 'tharanichandrasekaran2000@gmail.com')
  and email_confirmed_at is not null
on conflict do nothing;

create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.admin_users where user_id = (select auth.uid()));
$$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated;

-- 2. Remove every old rule on these tables, then switch protection on
do $$
declare r record;
begin
  for r in
    select policyname, tablename from pg_policies
    where schemaname = 'public'
      and tablename in ('products', 'reels', 'promos', 'testimonials', 'settings', 'orders', 'customers')
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

-- 3. Shop content: everyone reads, admins write
do $$
declare t text;
begin
  foreach t in array array['products', 'reels', 'promos', 'testimonials', 'settings'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "Anyone can read" on public.%I for select using (true)', t);
    execute format('create policy "Admins manage" on public.%I for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()))', t);
  end loop;
end $$;

-- 4. Customers: each person sees and edits their own profile
alter table public.customers enable row level security;
create policy "Admins manage" on public.customers for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "Read own profile" on public.customers for select to authenticated
  using (id = (select auth.uid()));
create policy "Create own profile" on public.customers for insert to authenticated
  with check (id = (select auth.uid()));
create policy "Edit own profile" on public.customers for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- 5. Orders: customers read and place their own; only admins edit or delete
alter table public.orders enable row level security;
create policy "Admins manage" on public.orders for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "Read own orders" on public.orders for select to authenticated
  using (user_id = (select auth.uid()));
create policy "Place own orders" on public.orders for insert to authenticated
  with check (user_id = (select auth.uid()));

-- The database stamps the buyer on each new order, so it can't be faked or forgotten
create or replace function public.stamp_order_owner()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if auth.uid() is not null then
    new.user_id := auth.uid();
  end if;
  return new;
end $$;
drop trigger if exists stamp_order_owner on public.orders;
create trigger stamp_order_owner before insert on public.orders
  for each row execute function public.stamp_order_owner();

-- Link earlier orders, which were saved without an owner, to the matching account
update public.orders o set user_id = u.id
from auth.users u
where o.user_id is null
  and u.email_confirmed_at is not null
  and lower(o.shipping_details->>'email') = lower(u.email);

-- 6. The only order change a customer can make: cancel their own before it ships
create or replace function public.cancel_my_order(order_id text)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  update public.orders o set status = 'Cancelled by Customer'
  where o.id = order_id
    and o.user_id = auth.uid()
    and coalesce(o.status, '') not in ('Shipped', 'Delivered', 'Cancelled', 'Cancelled by Customer');
  return found;
end $$;
revoke all on function public.cancel_my_order(text) from public, anon;
grant execute on function public.cancel_my_order(text) to authenticated;

-- 7. Track Order page: needs the exact order ID and the order's phone number,
--    and never returns the name, address, email or payment ID
create or replace function public.track_order(order_id text, phone text)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'id', o.id, 'status', o.status, 'trackingNumber', o.tracking_number,
    'notes', o.notes, 'items', o.items, 'timestamp', o.timestamp)
  from public.orders o
  where upper(o.id) = upper(trim(order_id))
    and length(regexp_replace(phone, '\D', '', 'g')) >= 10
    and right(regexp_replace(o.shipping_details->>'phone', '\D', '', 'g'), 10)
      = right(regexp_replace(phone, '\D', '', 'g'), 10);
$$;
revoke all on function public.track_order(text, text) from public;
grant execute on function public.track_order(text, text) to anon, authenticated;

commit;

-- 8. Result: the accounts that now have admin access.
--    If this is empty, nobody does: log in on the website once with the admin email
--    (Google or email + password), then run this file again.
select u.email as admin_account, u.raw_app_meta_data->'providers' as signs_in_with, u.last_sign_in_at
from public.admin_users a join auth.users u on u.id = a.user_id;
