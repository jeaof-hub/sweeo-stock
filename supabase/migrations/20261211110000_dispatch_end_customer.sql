-- PUBLIC COPY: applied to production on 11 Dec 2026. Real customer and site names are replaced by
-- placeholders (<CUSTOMER WITH END CUSTOMERS>, <SITE 1>, <SITE 2>); the repo is public and holds no customer data.
-- End customer ("ลูกค้าปลายทาง") on delivery notes, only for customers flagged has_end_customer (one project customer).
-- Requires 35_customers.sql.
-- 1) customers.has_end_customer flag + kind 'end_customer' (end customers never appear in the SWEEO customer pick list).
-- 2) dispatch_requests.end_customer, normalised to the list and cleared automatically when the customer is not flagged.
-- 3) set_dispatch_end_customer(): requester while pending, or founder/owner/admin while pending/approved.
-- 4) Backfill: the 5 flagged-customer notes whose site name was moved into the note by migration 35 become end customers.
begin;

alter table public.customers add column if not exists has_end_customer boolean not null default false;
alter table public.customers drop constraint if exists customers_kind_check;
alter table public.customers add constraint customers_kind_check check (kind in ('customer','internal','end_customer'));

do $$
declare n int;
begin
  update public.customers set has_end_customer = true where public.customer_key(name) = public.customer_key('<CUSTOMER WITH END CUSTOMERS>');
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'expected exactly one flagged customer, found %', n; end if;
end $$;

alter table public.dispatch_requests add column if not exists end_customer text not null default '';

create or replace function public.resolve_end_customer(p_name text)
returns text language plpgsql security definer set search_path = public
as $$
declare
  k text := public.customer_key(p_name);
  clean text := regexp_replace(btrim(coalesce(p_name,'')), '\s+', ' ', 'g');
  canon text;
begin
  if k = '' then return ''; end if;
  select c.name into canon from public.customer_aliases a join public.customers c on c.id = a.customer_id where a.alias_key = k;
  if canon is null then select c.name into canon from public.customers c where public.customer_key(c.name) = k; end if;
  if canon is null then
    insert into public.customers (name, kind, source, created_by) values (clean, 'end_customer', 'dispatch_requests', auth.uid())
    on conflict ((public.customer_key(name))) do nothing;
    select c.name into canon from public.customers c where public.customer_key(c.name) = k;
  end if;
  return coalesce(canon, clean);
end $$;
revoke all on function public.resolve_end_customer(text) from public, anon, authenticated;

create or replace function public.customer_has_end_customer(p_customer text)
returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.customers c where c.has_end_customer and public.customer_key(c.name) = public.customer_key(p_customer)) $$;
revoke all on function public.customer_has_end_customer(text) from public, anon;
grant execute on function public.customer_has_end_customer(text) to authenticated;

create or replace function public.dispatch_end_customer_guard()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if btrim(coalesce(new.end_customer,'')) = '' or not public.customer_has_end_customer(new.customer) then
    new.end_customer := '';
  else
    new.end_customer := public.resolve_end_customer(new.end_customer);
  end if;
  return new;
end $$;
revoke all on function public.dispatch_end_customer_guard() from public, anon, authenticated;
-- Runs after dispatch_requests_customer_normalize (trigger names fire in alphabetical order).
drop trigger if exists dispatch_requests_end_customer_guard on public.dispatch_requests;
create trigger dispatch_requests_end_customer_guard before insert or update of customer, end_customer on public.dispatch_requests
for each row execute function public.dispatch_end_customer_guard();

create or replace function public.set_dispatch_end_customer(p_request_id uuid, p_end_customer text)
returns text language plpgsql volatile security definer set search_path = public
as $$
declare r public.dispatch_requests%rowtype; saved text;
begin
  select * into r from public.dispatch_requests where id = p_request_id for update;
  if not found then raise exception 'ไม่พบใบเบิกนี้'; end if;
  if not ((r.requester_id = auth.uid() and r.status = 'pending')
          or (public.has_role(array['founder','owner','admin']) and r.status in ('pending','approved'))) then
    raise exception 'ไม่มีสิทธิ์แก้ลูกค้าปลายทางของใบนี้';
  end if;
  if btrim(coalesce(p_end_customer,'')) <> '' and not public.customer_has_end_customer(r.customer) then
    raise exception 'ลูกค้ารายนี้ไม่มีช่องลูกค้าปลายทาง';
  end if;
  update public.dispatch_requests set end_customer = coalesce(p_end_customer,''), updated_at = now()
  where id = p_request_id returning end_customer into saved;
  return saved;
end $$;
revoke all on function public.set_dispatch_end_customer(uuid, text) from public, anon;
grant execute on function public.set_dispatch_end_customer(uuid, text) to authenticated;

-- ---------- Backfill (reviewed 11 Dec 2026: 3 × <SITE 1>, 2 × to <SITE 2>) ----------
do $$
declare n int;
begin
  select count(*) into n from public.dispatch_requests
  where customer = '<CUSTOMER WITH END CUSTOMERS>' and note in ('<SITE 1>','to <SITE 2>') and end_customer = '';
  if n <> 5 then raise exception 'end customer backfill: expected 5 flagged-customer notes, found %', n; end if;
  update public.dispatch_requests
     set end_customer = case note when 'to <SITE 2>' then '<SITE 2>' else note end, note = ''
   where customer = '<CUSTOMER WITH END CUSTOMERS>' and note in ('<SITE 1>','to <SITE 2>') and end_customer = '';
  select count(*) into n from public.dispatch_requests where end_customer in ('<SITE 1>','<SITE 2>');
  if n <> 5 then raise exception 'end customer backfill wrote % rows', n; end if;
  if exists (select 1 from public.customers where name in ('<SITE 1>','<SITE 2>') and kind <> 'end_customer') then
    raise exception 'end customers must not join the SWEEO customer list';
  end if;
end $$;

-- ---------- Smoke tests (rolled back) ----------
do $$
declare boss uuid; pine uuid; other uuid; v text;
begin
  select user_id into boss from public.staff where role in ('founder','owner') and is_active order by role limit 1;
  select id into pine from public.dispatch_requests where customer = '<CUSTOMER WITH END CUSTOMERS>' and status = 'approved' order by created_at desc limit 1;
  select id into other from public.dispatch_requests where customer <> '<CUSTOMER WITH END CUSTOMERS>' and customer <> '' and status = 'approved' order by created_at desc limit 1;
  if boss is null or pine is null or other is null then raise exception 'smoke: fixtures missing'; end if;
  begin
    perform set_config('request.jwt.claim.sub', boss::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', boss, 'role', 'authenticated')::text, true);
    v := public.set_dispatch_end_customer(pine, '  smoke   end customer 36 ');
    if v <> 'smoke end customer 36' then raise exception 'smoke: end customer not saved (%)', v; end if;
    if not exists (select 1 from public.customers where name = 'smoke end customer 36' and kind = 'end_customer') then raise exception 'smoke: end customer kind'; end if;
    v := public.set_dispatch_end_customer(pine, '<site 1>');
    if v <> '<SITE 1>' then raise exception 'smoke: end customer not snapped (%)', v; end if;
    begin
      perform public.set_dispatch_end_customer(other, 'Someone');
      raise exception 'smoke: non flagged customer accepted';
    exception when raise_exception then
      if sqlerrm not like '%ไม่มีช่องลูกค้าปลายทาง%' then raise; end if;
    end;
    update public.dispatch_requests set customer = 'Other Shop Smoke' where id = pine;
    if (select end_customer from public.dispatch_requests where id = pine) <> '' then raise exception 'smoke: end customer kept after customer change'; end if;
    raise exception 'smoke_rollback';
  exception when raise_exception then
    if sqlerrm <> 'smoke_rollback' then raise; end if;
  end;
  if exists (select 1 from public.customers where name in ('smoke end customer 36','Other Shop Smoke')) then raise exception 'smoke: rollback failed'; end if;
end $$;

commit;
