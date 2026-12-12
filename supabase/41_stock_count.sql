-- Stock count sessions (annual / spot count), 12 Dec 2026.
-- * Admin/Owner/Founder opens a count round. Only one round can be open at a time.
-- * While a round is open, stock is locked: no stock-in, dispatch, return, adjustment or deletion of movements,
--   and no change of an item's opening balance. The lock is enforced in the database, so the web app, the
--   LINE bot and any RPC are all covered.
-- * Warehouse/Admin/Owner/Founder enter the counted quantity per item (can be re-entered until confirmed).
-- * Admin/Owner/Founder confirms: every counted item whose count differs from the system balance gets one
--   adjustment movement (source 'adjustment', same format as the single-item count adjust), then the round
--   closes and the lock lifts. Items not counted are left unchanged. A round can also be cancelled.
begin;

create table if not exists public.stock_counts (
  id uuid primary key default gen_random_uuid(),
  title text not null default '',
  count_date date not null,
  status text not null default 'open' check (status in ('open','applied','cancelled')),
  opened_by uuid not null references auth.users(id),
  opened_at timestamptz not null default now(),
  closed_by uuid references auth.users(id),
  closed_at timestamptz,
  adjusted_items integer,
  note text not null default ''
);
create unique index if not exists stock_counts_one_open on public.stock_counts ((true)) where status = 'open';

create table if not exists public.stock_count_lines (
  count_id uuid not null references public.stock_counts(id) on delete restrict,
  item_id text not null references public.items(id) on update cascade,
  counted_qty integer not null check (counted_qty >= 0),
  note text not null default '',
  counted_by uuid not null references auth.users(id),
  counted_at timestamptz not null default now(),
  system_qty numeric,          -- filled when the round is confirmed
  movement_id uuid references public.movements(id),
  primary key (count_id, item_id)
);

alter table public.stock_counts enable row level security;
alter table public.stock_count_lines enable row level security;
revoke all on table public.stock_counts, public.stock_count_lines from public, anon, authenticated;
grant select on table public.stock_counts, public.stock_count_lines to authenticated;
drop policy if exists stock_counts_read on public.stock_counts;
create policy stock_counts_read on public.stock_counts for select to authenticated
  using (public.has_role(array['warehouse','admin','owner','founder']));
drop policy if exists stock_count_lines_read on public.stock_count_lines;
create policy stock_count_lines_read on public.stock_count_lines for select to authenticated
  using (public.has_role(array['warehouse','admin','owner','founder']));

create or replace function public.open_stock_count_id()
returns uuid language sql stable security definer set search_path = public
as $$ select id from public.stock_counts where status = 'open' limit 1 $$;
revoke all on function public.open_stock_count_id() from public, anon;
grant execute on function public.open_stock_count_id() to authenticated;

-- ---------- the lock ----------
create or replace function public.stock_count_lock_movements()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if public.open_stock_count_id() is null then return new; end if;
  if current_setting('sweeo.stock_count_apply', true) = 'on' then return new; end if;
  raise exception using errcode = 'P0001',
    message = 'กำลังตรวจนับสต๊อก งดรับเข้า เบิกจ่าย และแก้ไขรายการชั่วคราว จนกว่าจะยืนยันหรือยกเลิกรอบนับ';
end $$;
revoke all on function public.stock_count_lock_movements() from public, anon, authenticated;
drop trigger if exists movements_stock_count_lock on public.movements;
create trigger movements_stock_count_lock before insert or update on public.movements
for each row execute function public.stock_count_lock_movements();

create or replace function public.stock_count_lock_items()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if public.open_stock_count_id() is null then return new; end if;
  if tg_op = 'INSERT' and coalesce(new.opening, 0) = 0 then return new; end if;
  if tg_op = 'UPDATE' and new.opening is not distinct from old.opening then return new; end if;
  raise exception using errcode = 'P0001',
    message = 'กำลังตรวจนับสต๊อก แก้ยอดยกมาไม่ได้จนกว่าจะยืนยันหรือยกเลิกรอบนับ';
end $$;
revoke all on function public.stock_count_lock_items() from public, anon, authenticated;
drop trigger if exists items_stock_count_lock on public.items;
create trigger items_stock_count_lock before insert or update of opening on public.items
for each row execute function public.stock_count_lock_items();

-- ---------- RPCs ----------
create or replace function public.open_stock_count(p_title text, p_date date default null)
returns uuid language plpgsql volatile security definer set search_path = public
as $$
declare d date := coalesce(p_date, timezone('Asia/Bangkok', now())::date); new_id uuid;
begin
  if not public.has_role(array['admin','owner','founder']) then
    raise exception using errcode = '42501', message = 'ไม่มีสิทธิ์เปิดรอบนับสต๊อก';
  end if;
  if d > timezone('Asia/Bangkok', now())::date then raise exception 'วันที่นับต้องไม่เป็นวันในอนาคต'; end if;
  if public.open_stock_count_id() is not null then raise exception 'มีรอบนับที่เปิดอยู่แล้ว'; end if;
  insert into public.stock_counts (title, count_date, opened_by)
  values (coalesce(nullif(btrim(p_title), ''), 'ตรวจนับ ' || to_char(d, 'DD/MM/YYYY')), d, auth.uid())
  returning id into new_id;
  return new_id;
end $$;
revoke all on function public.open_stock_count(text, date) from public, anon;
grant execute on function public.open_stock_count(text, date) to authenticated;

-- p_qty null removes the item's count (back to "not counted").
create or replace function public.set_stock_count_line(p_count uuid, p_item text, p_qty integer, p_note text default '')
returns void language plpgsql volatile security definer set search_path = public
as $$
declare st text;
begin
  if not public.has_role(array['warehouse','admin','owner','founder']) then
    raise exception using errcode = '42501', message = 'ไม่มีสิทธิ์บันทึกผลนับ';
  end if;
  select status into st from public.stock_counts where id = p_count;
  if st is null then raise exception 'ไม่พบรอบนับ'; end if;
  if st <> 'open' then raise exception 'รอบนับนี้ปิดแล้ว'; end if;
  if not exists (select 1 from public.items where id = p_item and active) then raise exception 'ไม่พบสินค้า'; end if;
  if p_qty is null then
    delete from public.stock_count_lines where count_id = p_count and item_id = p_item;
    return;
  end if;
  if p_qty < 0 or p_qty > 100000000 then raise exception 'จำนวนที่นับได้ต้องเป็นจำนวนเต็ม 0 ขึ้นไป'; end if;
  insert into public.stock_count_lines (count_id, item_id, counted_qty, note, counted_by, counted_at)
  values (p_count, p_item, p_qty, btrim(coalesce(p_note, '')), auth.uid(), now())
  on conflict (count_id, item_id) do update
    set counted_qty = excluded.counted_qty, note = excluded.note, counted_by = excluded.counted_by, counted_at = excluded.counted_at;
end $$;
revoke all on function public.set_stock_count_line(uuid, text, integer, text) from public, anon;
grant execute on function public.set_stock_count_line(uuid, text, integer, text) to authenticated;

create or replace function public.apply_stock_count(p_count uuid)
returns jsonb language plpgsql volatile security definer set search_path = public
as $$
declare c public.stock_counts%rowtype; l record; diff numeric; mv uuid;
  n_adj int := 0; n_in numeric := 0; n_out numeric := 0; n_lines int := 0;
begin
  if not public.has_role(array['admin','owner','founder']) then
    raise exception using errcode = '42501', message = 'ไม่มีสิทธิ์ยืนยันการปรับยอด';
  end if;
  select * into c from public.stock_counts where id = p_count for update;
  if not found then raise exception 'ไม่พบรอบนับ'; end if;
  if c.status <> 'open' then raise exception 'รอบนับนี้ปิดแล้ว'; end if;
  perform set_config('sweeo.stock_count_apply', 'on', true);
  for l in
    select x.item_id, x.counted_qty, x.note, i.code, i.model,
      coalesce(i.opening, 0) + coalesce((select sum(case when m.kind = 'in' then m.qty else -m.qty end)
        from public.movements m where m.item_id = x.item_id and m.deleted_at is null), 0) as bal
    from public.stock_count_lines x join public.items i on i.id = x.item_id
    where x.count_id = p_count order by x.item_id
  loop
    n_lines := n_lines + 1;
    diff := l.counted_qty - l.bal; mv := null;
    if diff <> 0 then
      insert into public.movements (item_id, code, model, date, kind, qty, customer, doc_no, dept, note, source, created_by)
      values (l.item_id, coalesce(l.code, ''), coalesce(l.model, ''), c.count_date, case when diff > 0 then 'in' else 'out' end,
        abs(diff), 'ปรับยอดตามการตรวจนับ', '', 'Stock Adjust',
        concat_ws('  ', 'นับได้ ' || l.counted_qty, c.title, nullif(l.note, '')), 'adjustment', auth.uid())
      returning id into mv;
      n_adj := n_adj + 1;
      if diff > 0 then n_in := n_in + diff; else n_out := n_out - diff; end if;
    end if;
    update public.stock_count_lines set system_qty = l.bal, movement_id = mv where count_id = p_count and item_id = l.item_id;
  end loop;
  perform set_config('sweeo.stock_count_apply', 'off', true);
  update public.stock_counts set status = 'applied', closed_by = auth.uid(), closed_at = now(), adjusted_items = n_adj where id = p_count;
  return jsonb_build_object('counted', n_lines, 'adjusted', n_adj, 'qty_in', n_in, 'qty_out', n_out);
end $$;
revoke all on function public.apply_stock_count(uuid) from public, anon;
grant execute on function public.apply_stock_count(uuid) to authenticated;

create or replace function public.cancel_stock_count(p_count uuid)
returns void language plpgsql volatile security definer set search_path = public
as $$
begin
  if not public.has_role(array['admin','owner','founder']) then
    raise exception using errcode = '42501', message = 'ไม่มีสิทธิ์ยกเลิกรอบนับ';
  end if;
  update public.stock_counts set status = 'cancelled', closed_by = auth.uid(), closed_at = now()
  where id = p_count and status = 'open';
  if not found then raise exception 'รอบนับนี้ปิดแล้วหรือไม่พบ'; end if;
end $$;
revoke all on function public.cancel_stock_count(uuid) from public, anon;
grant execute on function public.cancel_stock_count(uuid) to authenticated;

do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'stock_counts') then
    alter publication supabase_realtime add table public.stock_counts;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'stock_count_lines') then
    alter publication supabase_realtime add table public.stock_count_lines;
  end if;
exception when undefined_object then null;
end $$;

commit;
