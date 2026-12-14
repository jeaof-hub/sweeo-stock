-- Production orders placed with the factory ("สั่งแล้ว รอของ"), 14 Dec 2026.
-- Mirrors the Order History lots of the Plan Order workbook so the app stops listing items that are
-- already ordered as "ต้องสั่งผลิต".
-- * Admin/Owner/Founder record an order lot (LOT number, order date, lines). A line normally points to an
--   item; an item not yet in the app (e.g. a new code still "TBA") is kept as a text label.
-- * Arrival is not stored: the app matches each line against STOCK IN movements of that item dated on or
--   after the order date (oldest order first) and treats the line as received once the quantity is reached.
-- * A line can be closed by hand (partly received and finished, or cancelled by the factory).
-- * Every member who can read stock (is_reader) can see orders; nobody writes the tables directly.
begin;

create table if not exists public.production_orders (
  id uuid primary key default gen_random_uuid(),
  lot text not null unique check (btrim(lot) <> ''),
  order_date date not null,
  note text not null default '',
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);

create table if not exists public.production_order_lines (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.production_orders(id) on delete cascade,
  item_id text references public.items(id) on update cascade,
  item_label text not null default '',
  qty integer not null check (qty > 0),
  closed_at timestamptz,
  closed_by uuid references auth.users(id),
  close_note text not null default '',
  check (item_id is not null or btrim(item_label) <> '')
);
create index if not exists production_order_lines_item on public.production_order_lines (item_id);

alter table public.production_orders enable row level security;
alter table public.production_order_lines enable row level security;
revoke all on table public.production_orders, public.production_order_lines from public, anon, authenticated;
grant select on table public.production_orders, public.production_order_lines to authenticated;
drop policy if exists production_orders_read on public.production_orders;
create policy production_orders_read on public.production_orders for select to authenticated using (public.is_reader());
drop policy if exists production_order_lines_read on public.production_order_lines;
create policy production_order_lines_read on public.production_order_lines for select to authenticated using (public.is_reader());

-- p_lines: [{"item_id": "r057", "qty": 500}, {"label": "LED T8 18W 6500K (no box)", "qty": 1000}, ...]
create or replace function public.create_production_order(p_lot text, p_date date, p_note text, p_lines jsonb)
returns uuid language plpgsql volatile security definer set search_path = public
as $$
declare new_id uuid; l jsonb; it text; lbl text; q integer; n int := 0;
begin
  if not public.has_role(array['admin','owner','founder']) then
    raise exception using errcode = '42501', message = 'ไม่มีสิทธิ์บันทึกการสั่งผลิต';
  end if;
  if btrim(coalesce(p_lot, '')) = '' then raise exception 'กรุณาระบุเลข LOT'; end if;
  if p_date is null or p_date > timezone('Asia/Bangkok', now())::date then raise exception 'วันที่สั่งต้องไม่เป็นวันในอนาคต'; end if;
  if exists (select 1 from public.production_orders where lower(btrim(lot)) = lower(btrim(p_lot))) then raise exception 'มีเลข LOT นี้แล้ว'; end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then raise exception 'กรุณาใส่สินค้าอย่างน้อย 1 รายการ'; end if;
  insert into public.production_orders (lot, order_date, note, created_by)
  values (btrim(p_lot), p_date, btrim(coalesce(p_note, '')), auth.uid()) returning id into new_id;
  for l in select * from jsonb_array_elements(p_lines) loop
    it := nullif(btrim(coalesce(l->>'item_id', '')), '');
    lbl := btrim(coalesce(l->>'label', ''));
    begin q := (l->>'qty')::integer; exception when others then q := null; end;
    if q is null or q <= 0 then raise exception 'จำนวนที่สั่งต้องเป็นจำนวนเต็มมากกว่า 0'; end if;
    if it is not null and not exists (select 1 from public.items where id = it) then raise exception 'ไม่พบสินค้า %', it; end if;
    if it is null and lbl = '' then raise exception 'กรุณาเลือกสินค้าหรือพิมพ์ชื่อสินค้า'; end if;
    insert into public.production_order_lines (order_id, item_id, item_label, qty) values (new_id, it, lbl, q);
    n := n + 1;
  end loop;
  return new_id;
end $$;
revoke all on function public.create_production_order(text, date, text, jsonb) from public, anon;
grant execute on function public.create_production_order(text, date, text, jsonb) to authenticated;

create or replace function public.close_production_order_line(p_line uuid, p_note text)
returns void language plpgsql volatile security definer set search_path = public
as $$
begin
  if not public.has_role(array['admin','owner','founder']) then
    raise exception using errcode = '42501', message = 'ไม่มีสิทธิ์ปิดรายการสั่งผลิต';
  end if;
  if btrim(coalesce(p_note, '')) = '' then raise exception 'กรุณาระบุเหตุผลที่ปิดรายการ'; end if;
  update public.production_order_lines set closed_at = now(), closed_by = auth.uid(), close_note = btrim(p_note)
  where id = p_line and closed_at is null;
  if not found then raise exception 'รายการนี้ปิดแล้วหรือไม่พบ'; end if;
end $$;
revoke all on function public.close_production_order_line(uuid, text) from public, anon;
grant execute on function public.close_production_order_line(uuid, text) to authenticated;

do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'production_orders') then
    alter publication supabase_realtime add table public.production_orders;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'production_order_lines') then
    alter publication supabase_realtime add table public.production_order_lines;
  end if;
exception when undefined_object then null;
end $$;

commit;
