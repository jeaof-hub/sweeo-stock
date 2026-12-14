-- Count lists for stock count rounds, 14 Dec 2026.
-- Aof: the items to count are the ones on the ERP count tags, so a round can be opened on a list
-- (e.g. "ERP TH110 year-end count 2569", 224 codes) instead of every item in the app.
-- * stock_count_lists + stock_count_list_items hold such a list: app item, ERP item code, ERP quantity and tag numbers.
--   Lists are loaded by the database admin from the ERP file (never committed: the repo is public).
-- * A round opened with p_list counts only the items of that list; set_stock_count_line refuses any other item.
-- * Readers: who can read rounds; a counter only the list of the round that is open.
begin;

create table if not exists public.stock_count_lists (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  source text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.stock_count_list_items (
  list_id uuid not null references public.stock_count_lists(id) on delete cascade,
  item_id text not null references public.items(id) on update cascade,
  erp_code text not null default '',
  erp_qty numeric,
  erp_tags text not null default '',
  sort_order integer not null default 0,
  primary key (list_id, item_id)
);

alter table public.stock_counts add column if not exists list_id uuid references public.stock_count_lists(id);

alter table public.stock_count_lists enable row level security;
alter table public.stock_count_list_items enable row level security;
revoke all on table public.stock_count_lists, public.stock_count_list_items from public, anon, authenticated;
grant select on table public.stock_count_lists, public.stock_count_list_items to authenticated;
drop policy if exists stock_count_lists_read on public.stock_count_lists;
create policy stock_count_lists_read on public.stock_count_lists for select to authenticated
  using (public.has_role(array['warehouse','admin','owner','founder'])
    or (public.has_role(array['counter']) and exists (select 1 from public.stock_counts c where c.list_id = stock_count_lists.id and c.status = 'open')));
drop policy if exists stock_count_list_items_read on public.stock_count_list_items;
create policy stock_count_list_items_read on public.stock_count_list_items for select to authenticated
  using (public.has_role(array['warehouse','admin','owner','founder'])
    or (public.has_role(array['counter']) and exists (select 1 from public.stock_counts c where c.list_id = stock_count_list_items.list_id and c.status = 'open')));

drop function if exists public.open_stock_count(text, date);
create or replace function public.open_stock_count(p_title text, p_date date default null, p_list uuid default null)
returns uuid language plpgsql volatile security definer set search_path = public
as $$
declare d date := coalesce(p_date, timezone('Asia/Bangkok', now())::date); new_id uuid;
begin
  if not public.has_role(array['admin','owner','founder']) then
    raise exception using errcode = '42501', message = 'ไม่มีสิทธิ์เปิดรอบนับสต๊อก';
  end if;
  if d > timezone('Asia/Bangkok', now())::date then raise exception 'วันที่นับต้องไม่เป็นวันในอนาคต'; end if;
  if public.open_stock_count_id() is not null then raise exception 'มีรอบนับที่เปิดอยู่แล้ว'; end if;
  if p_list is not null and not exists (select 1 from public.stock_count_list_items where list_id = p_list) then
    raise exception 'ไม่พบรายการที่จะนับ';
  end if;
  insert into public.stock_counts (title, count_date, opened_by, list_id)
  values (coalesce(nullif(btrim(p_title), ''), 'ตรวจนับ ' || to_char(d, 'DD/MM/YYYY')), d, auth.uid(), p_list)
  returning id into new_id;
  return new_id;
end $$;
revoke all on function public.open_stock_count(text, date, uuid) from public, anon;
grant execute on function public.open_stock_count(text, date, uuid) to authenticated;

create or replace function public.set_stock_count_line(p_count uuid, p_item text, p_qty integer, p_note text default '')
returns void language plpgsql volatile security definer set search_path = public
as $$
declare st text; lst uuid;
begin
  if not public.has_role(array['counter','warehouse','admin','owner','founder']) then
    raise exception using errcode = '42501', message = 'ไม่มีสิทธิ์บันทึกผลนับ';
  end if;
  select status, list_id into st, lst from public.stock_counts where id = p_count;
  if st is null then raise exception 'ไม่พบรอบนับ'; end if;
  if st <> 'open' then raise exception 'รอบนับนี้ปิดแล้ว'; end if;
  if not exists (select 1 from public.items where id = p_item and active) then raise exception 'ไม่พบสินค้า'; end if;
  if lst is not null and not exists (select 1 from public.stock_count_list_items where list_id = lst and item_id = p_item) then
    raise exception 'สินค้านี้ไม่อยู่ในรายการที่ต้องนับของรอบนี้';
  end if;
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

commit;
