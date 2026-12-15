-- 45: only the owner and founder may confirm (apply) or cancel a stock count round.
-- Admin can still open a round, count and download CSV. Function bodies are unchanged from 41 apart from the role check.
-- Background: on 2026-12-15 an admin confirmed the annual round with 11 of 224 items counted, closing it for everyone.

create or replace function public.apply_stock_count(p_count uuid)
returns jsonb language plpgsql volatile security definer set search_path = public
as $$
declare c public.stock_counts%rowtype; l record; diff numeric; mv uuid;
  n_adj int := 0; n_in numeric := 0; n_out numeric := 0; n_lines int := 0;
begin
  if not public.has_role(array['owner','founder']) then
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
  if not public.has_role(array['owner','founder']) then
    raise exception using errcode = '42501', message = 'ไม่มีสิทธิ์ยกเลิกรอบนับ';
  end if;
  update public.stock_counts set status = 'cancelled', closed_by = auth.uid(), closed_at = now()
  where id = p_count and status = 'open';
  if not found then raise exception 'รอบนับนี้ปิดแล้วหรือไม่พบ'; end if;
end $$;
revoke all on function public.cancel_stock_count(uuid) from public, anon;
grant execute on function public.cancel_stock_count(uuid) to authenticated;

