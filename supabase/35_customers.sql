-- Customer master list: one canonical name per customer.
-- 1) customers + customer_aliases tables (readable by all active staff; written only by this migration and the trigger).
-- 2) resolve_customer(): maps any typed name (case/space-insensitive) to its canonical name, optionally adding new names.
-- 3) Triggers normalise customer on new movements, dispatch requests and invoices (web app, RPCs and the LINE bot alike).
-- 4) Backfill: renames the duplicate spellings Aof approved on 11 Dec 2026 (matched ignoring repeated spaces). Text after the name (IDs, site names)
--    moves into the row's note so nothing is lost. Aborts if the number of rows to rename differs from what was reviewed.
begin;

create or replace function public.customer_key(p text)
returns text language sql immutable set search_path = public
as $$ select lower(regexp_replace(btrim(coalesce(p,'')), '\s+', ' ', 'g')) $$;

create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  kind text not null default 'customer' check (kind in ('customer','internal')),
  active boolean not null default true,
  source text not null default 'app',
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);
create unique index if not exists customers_name_key_idx on public.customers (public.customer_key(name));

create table if not exists public.customer_aliases (
  alias_key text primary key,
  alias text not null,
  customer_id uuid not null references public.customers(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.customers enable row level security;
alter table public.customer_aliases enable row level security;
revoke all on table public.customers, public.customer_aliases from public, anon, authenticated;
grant select on table public.customers, public.customer_aliases to authenticated;
drop policy if exists customers_read on public.customers;
create policy customers_read on public.customers for select to authenticated using (public.is_reader());
drop policy if exists customer_aliases_read on public.customer_aliases;
create policy customer_aliases_read on public.customer_aliases for select to authenticated using (public.is_reader());

create or replace function public.resolve_customer(p_name text, p_create boolean default false, p_source text default 'app')
returns text language plpgsql security definer set search_path = public
as $$
declare
  k text := public.customer_key(p_name);
  clean text := regexp_replace(btrim(coalesce(p_name,'')), '\s+', ' ', 'g');
  canon text;
begin
  if k = '' then return coalesce(p_name, ''); end if;
  select c.name into canon from public.customer_aliases a join public.customers c on c.id = a.customer_id where a.alias_key = k;
  if canon is null then select c.name into canon from public.customers c where public.customer_key(c.name) = k; end if;
  if canon is null and p_create then
    insert into public.customers (name, source, created_by) values (clean, p_source, auth.uid())
    on conflict ((public.customer_key(name))) do nothing;
    select c.name into canon from public.customers c where public.customer_key(c.name) = k;
  end if;
  return coalesce(canon, clean);
end $$;
revoke all on function public.resolve_customer(text, boolean, text) from public, anon;
grant execute on function public.resolve_customer(text, boolean, text) to authenticated;

create or replace function public.normalize_customer_name()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if new.customer is not null and btrim(new.customer) <> '' then
    new.customer := public.resolve_customer(new.customer, true, tg_table_name);
  end if;
  return new;
end $$;
revoke all on function public.normalize_customer_name() from public, anon, authenticated;

-- ---------- Approved mapping (11 Dec 2026) ----------
create temp table customer_merge (old_name text primary key, canonical text not null, suffix text not null default '') on commit drop;
insert into customer_merge values
  ('Triple P','TripleP Electric Supplies Co.,Ltd.',''),
  ('A.C.B engineering','A.C.B. Engineering Co., Ltd.',''),
  ('ACB','A.C.B. Engineering Co., Ltd.',''),
  ('CSK','CSK HOME CENTER Co.,LTD.',''),
  ('CSK Home (15360-2604270001)','CSK HOME CENTER Co.,LTD.','15360-2604270001'),
  ('CSK Home Center Company Limited (Head Office)','CSK HOME CENTER Co.,LTD.',''),
  ('E.H.S. Systems Co., Ltd. (Head Office)','E.H.S. SYSTEMS CO.,LTD.',''),
  ('E.H.S. SYSTEMS CO.,LTD. ID:20260909003','E.H.S. SYSTEMS CO.,LTD.','ID:20260909003'),
  ('EHS','E.H.S. SYSTEMS CO.,LTD.',''),
  ('Max Flow','MAX FLOW INDUSTRY CO.,LTD.',''),
  ('Max FLOW INDUSTRY CO.,LTD.','MAX FLOW INDUSTRY CO.,LTD.',''),
  ('Max Flow Industry Company Limited (Head Office)','MAX FLOW INDUSTRY CO.,LTD.',''),
  ('Mr. Preeya','Mr.Preeya Chidnok.',''),
  ('Mr.Preeya','Mr.Preeya Chidnok.',''),
  ('Mr.Preeya Chidnok. ID:20260909004','Mr.Preeya Chidnok.','ID:20260909004'),
  ('Mr.Preeya Chidnok. Void','Mr.Preeya Chidnok.','Void'),
  ('Mr.Preeya Chidnok. CN','Mr.Preeya Chidnok.','CN'),
  ('Oishi Trading','Oishi Trading Co.,Ltd.',''),
  ('P.K.M. ENGINEERING CO,.LTD.','P.K.M. ENGINEERING CO.,LTD.',''),
  ('Quality Home Mart','Quality Home Mart Co., Ltd.',''),
  ('Quality Home ID:20260909002','Quality Home Mart Co., Ltd.','ID:20260909002'),
  ('R.F.C. Engineering and Enterprise Company Limited (Head Office)','R.F.C.Engineering And Enterprise Co.,Ltd.',''),
  ('ST Green World','ST GREEN WORLD BCG Co.,LTD.',''),
  ('T Wasadu','T Wasadu 2017',''),
  ('T Wasadu 2017. ID:20260909001','T Wasadu 2017','ID:20260909001'),
  ('T wasadu2017','T Wasadu 2017',''),
  ('TDL ENGINEERING','TDL ENGINEERING CO.,LTD.',''),
  ('Sathienkit hardware','Satiankit Hardware.',''),
  ('Pine Field Co.,Ltd. Pinthong','Pine Field Co.,Ltd.','Pinthong'),
  ('Pine Field Co.,Ltd. to P.M.C.E.','Pine Field Co.,Ltd.','to P.M.C.E.'),
  ('Pine Field Co.,Ltd. Thai car show PO2026/06371','Pine Field Co.,Ltd.','Thai car show PO2026/06371');

-- Names that are not customers: kept in the list so they are recognised, but never offered as customers.
insert into public.customers (name, kind, source) values
  ('STOCK IN','internal','migration'),
  ('STOCK ADJUST - physical count','internal','migration'),
  ('ปรับยอดตามการตรวจนับ','internal','migration'),
  ('Rework items','internal','migration'),
  ('Return Rework items','internal','migration'),
  ('test','internal','migration'),
  ('Testing at Tatung Factory','internal','migration')
on conflict ((public.customer_key(name))) do nothing;

do $$
declare
  mv_n int; dr_n int; inv_n int;
  mv_rows_before bigint; mv_qty_before numeric; mv_rows_after bigint; mv_qty_after numeric;
  left_n int; missing_n int;
begin
  select count(*) into mv_n from public.movements m join customer_merge x on regexp_replace(btrim(m.customer), '\s+', ' ', 'g') = x.old_name where m.deleted_at is null;
  select count(*) into dr_n from public.dispatch_requests r join customer_merge x on regexp_replace(btrim(r.customer), '\s+', ' ', 'g') = x.old_name;
  select count(*) into inv_n from public.invoices i join customer_merge x on regexp_replace(btrim(i.customer), '\s+', ' ', 'g') = x.old_name;
  -- Reviewed on 11 Dec 2026: 251 movements, 5 dispatch requests, 5 invoices.
  if (mv_n, dr_n, inv_n) is distinct from (251, 5, 5) then
    raise exception 'customer merge: expected 251/5/5 rows, found %/%/% — data changed since review, recount first', mv_n, dr_n, inv_n;
  end if;

  select count(*), coalesce(sum(case when kind = 'in' then qty else -qty end), 0) into mv_rows_before, mv_qty_before
  from public.movements where deleted_at is null;

  -- Movements are immutable by design; this one reviewed rename bypasses the guard. The audit trigger stays on,
  -- so every renamed row appears in the change log (actor: system/database admin).
  alter table public.movements disable trigger movements_guard;
  update public.movements m
     set customer = x.canonical,
         note = case when x.suffix = '' then m.note
                     when btrim(coalesce(m.note,'')) = '' then x.suffix
                     else m.note || ' · ' || x.suffix end
    from customer_merge x
   where regexp_replace(btrim(m.customer), '\s+', ' ', 'g') = x.old_name and m.deleted_at is null;
  alter table public.movements enable trigger movements_guard;

  update public.dispatch_requests r
     set customer = x.canonical,
         note = case when x.suffix = '' then r.note
                     when btrim(coalesce(r.note,'')) = '' then x.suffix
                     else r.note || ' · ' || x.suffix end
    from customer_merge x
   where regexp_replace(btrim(r.customer), '\s+', ' ', 'g') = x.old_name;

  update public.invoices i set customer = x.canonical from customer_merge x where regexp_replace(btrim(i.customer), '\s+', ' ', 'g') = x.old_name;

  select count(*), coalesce(sum(case when kind = 'in' then qty else -qty end), 0) into mv_rows_after, mv_qty_after
  from public.movements where deleted_at is null;
  if (mv_rows_before, mv_qty_before) is distinct from (mv_rows_after, mv_qty_after) then
    raise exception 'customer merge changed movement totals: % / % -> % / %', mv_rows_before, mv_qty_before, mv_rows_after, mv_qty_after;
  end if;

  select count(*) into left_n from (
    select customer from public.movements where deleted_at is null union all
    select customer from public.dispatch_requests union all
    select customer from public.invoices) t
  join customer_merge x on regexp_replace(btrim(t.customer), '\s+', ' ', 'g') = x.old_name;
  if left_n <> 0 then raise exception 'customer merge left % rows with old names', left_n; end if;
end $$;

-- Every customer name in use (live rows) joins the list; the old spellings become aliases of their canonical name.
insert into public.customers (name, source)
select distinct on (public.customer_key(t.customer)) regexp_replace(btrim(t.customer), '\s+', ' ', 'g'), 'migration'
from (
  select customer from public.movements where deleted_at is null union all
  select customer from public.dispatch_requests union all
  select customer from public.invoices) t
where btrim(coalesce(t.customer,'')) <> ''
order by public.customer_key(t.customer), t.customer
on conflict ((public.customer_key(name))) do nothing;

insert into public.customer_aliases (alias_key, alias, customer_id)
select public.customer_key(x.old_name), x.old_name, c.id
from customer_merge x join public.customers c on public.customer_key(c.name) = public.customer_key(x.canonical)
where public.customer_key(x.old_name) <> public.customer_key(x.canonical)
on conflict (alias_key) do nothing;

do $$
declare missing_n int; alias_n int;
begin
  select count(*) into missing_n from (
    select customer from public.movements where deleted_at is null union all
    select customer from public.dispatch_requests union all
    select customer from public.invoices) t
  where btrim(coalesce(t.customer,'')) <> ''
    and not exists (select 1 from public.customers c where public.customer_key(c.name) = public.customer_key(t.customer));
  if missing_n <> 0 then raise exception 'customers list is missing % names in use', missing_n; end if;
  select count(*) into alias_n from public.customer_aliases;
  if alias_n < 30 then raise exception 'expected at least 30 aliases, found %', alias_n; end if;
end $$;

drop trigger if exists movements_customer_normalize on public.movements;
create trigger movements_customer_normalize before insert on public.movements
for each row execute function public.normalize_customer_name();
drop trigger if exists dispatch_requests_customer_normalize on public.dispatch_requests;
create trigger dispatch_requests_customer_normalize before insert or update of customer on public.dispatch_requests
for each row execute function public.normalize_customer_name();
drop trigger if exists invoices_customer_normalize on public.invoices;
create trigger invoices_customer_normalize before insert or update of customer on public.invoices
for each row execute function public.normalize_customer_name();

-- ---------- Smoke tests (rolled back) ----------
do $$
declare r text; n_before int; n_after int;
begin
  if public.resolve_customer('  triple   p ') <> 'TripleP Electric Supplies Co.,Ltd.' then raise exception 'smoke: alias not resolved'; end if;
  if public.resolve_customer('tripleP electric supplies co.,ltd.') <> 'TripleP Electric Supplies Co.,Ltd.' then raise exception 'smoke: case not resolved'; end if;
  if public.resolve_customer('Sathienkit  Hardware') <> 'Satiankit Hardware.' then raise exception 'smoke: Sathienkit alias'; end if;
  if public.resolve_customer('Thriven Development') <> 'Thriven Development' then raise exception 'smoke: Thriven must stay separate'; end if;
  if public.resolve_customer('') <> '' then raise exception 'smoke: blank'; end if;
  begin
    select count(*) into n_before from public.customers;
    r := public.resolve_customer('Smoke Test Customer 35', true, 'smoke');
    select count(*) into n_after from public.customers;
    if r <> 'Smoke Test Customer 35' or n_after <> n_before + 1 then raise exception 'smoke: new customer not added'; end if;
    if public.resolve_customer('smoke test customer 35', true) <> 'Smoke Test Customer 35' then raise exception 'smoke: new customer not reused'; end if;
    raise exception 'smoke_rollback';
  exception when raise_exception then
    if sqlerrm <> 'smoke_rollback' then raise; end if;
  end;
  if exists (select 1 from public.customers where name = 'Smoke Test Customer 35') then raise exception 'smoke: rollback failed'; end if;
end $$;

commit;
