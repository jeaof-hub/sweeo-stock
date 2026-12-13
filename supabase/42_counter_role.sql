-- New role "counter" (ผู้ตรวจนับ), 13 Dec 2026.
-- A counter only takes part in stock count rounds (migration 41):
-- * sees the open round and the list of active items with their current balance (Aof: show the system quantity
--   so a matching item can be ticked); no prices, history, customers or LINE;
-- * enters counted quantities; cannot open, confirm or cancel a round.
-- is_reader() stays unchanged, so every existing table and RPC keeps refusing this role.
begin;

alter table public.staff drop constraint if exists staff_role_check;
alter table public.staff add constraint staff_role_check
  check (role in ('founder', 'owner', 'admin', 'warehouse', 'auditor', 'counter'));

drop policy if exists stock_counts_read on public.stock_counts;
create policy stock_counts_read on public.stock_counts for select to authenticated
  using (public.has_role(array['warehouse','admin','owner','founder'])
    or (public.has_role(array['counter']) and status = 'open'));
drop policy if exists stock_count_lines_read on public.stock_count_lines;
create policy stock_count_lines_read on public.stock_count_lines for select to authenticated
  using (public.has_role(array['warehouse','admin','owner','founder'])
    or (public.has_role(array['counter']) and exists (select 1 from public.stock_counts c where c.id = count_id and c.status = 'open')));

-- Item list for counting with the current balance. Counters only (other roles read items directly).
create or replace function public.stock_count_items()
returns table (id text, code text, model text, spec text, type text, dept text, loc text, sort_order integer, bal numeric)
language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.has_role(array['counter']) then
    raise exception using errcode = '42501', message = 'ไม่มีสิทธิ์';
  end if;
  return query select i.id, i.code, i.model, i.spec, i.type, i.dept, i.loc, i.sort_order::integer,
      coalesce(i.opening, 0) + coalesce((select sum(case when m.kind = 'in' then m.qty else -m.qty end)
        from public.movements m where m.item_id = i.id and m.deleted_at is null), 0)
    from public.items i where i.active order by i.sort_order, i.id;
end $$;
revoke all on function public.stock_count_items() from public, anon;
grant execute on function public.stock_count_items() to authenticated;

create or replace function public.set_stock_count_line(p_count uuid, p_item text, p_qty integer, p_note text default '')
returns void language plpgsql volatile security definer set search_path = public
as $$
declare st text;
begin
  if not public.has_role(array['counter','warehouse','admin','owner','founder']) then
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

-- Counters never use LINE: unlink like the executive role.
create or replace function public.disable_staff_line_link()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if (not new.is_active) or new.role in ('auditor', 'counter') then
    update public.staff_line_links set active = false where user_id = new.user_id and active;
    delete from public.line_notification_recipients where user_id = new.user_id;
  end if;
  return new;
end $$;

commit;
