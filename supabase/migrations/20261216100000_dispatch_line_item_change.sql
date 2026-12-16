-- 46: change the item on an approved delivery-note line (owner/founder), e.g. when the wrong code was picked.
-- Background: 15 Dec 2026 TD-20261006-00052 recorded 13 pcs LHC-UFO200B-6590 but LOC-HB68-200H-65H00192 was sent;
-- it was fixed by hand in SQL. This makes the same fix a button with a reason and a history.
--
-- What the change does, in one transaction:
--   * soft-deletes the line's stock-out movement (stays in history and change log),
--   * inserts the same stock-out for the new item (same date, qty, customer, TD, dept, sale),
--   * points the line at the new item and movement. Quantity, INV link and everything else stay.
--   * keeps a row in dispatch_line_item_changes.
-- Refused while a stock count round is open (movement lock), for lines with returns or a pending qty change.
begin;

create table if not exists public.dispatch_line_item_changes (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.dispatch_requests(id) on delete restrict,
  line_id uuid not null references public.dispatch_request_lines(id) on delete restrict,
  old_item_id text not null,
  old_code text not null default '',
  old_model text not null default '',
  new_item_id text not null,
  new_code text not null default '',
  new_model text not null default '',
  qty numeric not null,
  old_movement_id uuid references public.movements(id) on delete restrict,
  new_movement_id uuid not null references public.movements(id) on delete restrict,
  reason text not null check (btrim(reason) <> ''),
  changed_by uuid not null references auth.users(id),
  changed_at timestamptz not null default now()
);
create index if not exists dispatch_line_item_changes_request_idx on public.dispatch_line_item_changes(request_id);
create index if not exists dispatch_line_item_changes_line_idx on public.dispatch_line_item_changes(line_id);

alter table public.dispatch_line_item_changes enable row level security;
revoke all on table public.dispatch_line_item_changes from public, anon, authenticated;
grant select on table public.dispatch_line_item_changes to authenticated;
drop policy if exists dispatch_line_item_changes_read on public.dispatch_line_item_changes;
create policy dispatch_line_item_changes_read on public.dispatch_line_item_changes for select to authenticated using (
  exists (select 1 from public.dispatch_requests r where r.id = dispatch_line_item_changes.request_id and (
    public.has_role(array['admin','owner','founder'])
    or (public.has_role(array['warehouse']) and r.requester_id = auth.uid())
    or (public.has_role(array['auditor']) and r.status = 'approved'))));

create or replace function public.change_dispatch_line_item(p_line_id uuid, p_item_id text, p_reason text)
returns uuid language plpgsql volatile security definer set search_path = public
as $$
declare
  l public.dispatch_request_lines%rowtype; r public.dispatch_requests%rowtype;
  old_it public.items%rowtype; new_it public.items%rowtype; m public.movements%rowtype; mv uuid; why text := btrim(coalesce(p_reason, ''));
begin
  if not public.has_role(array['owner','founder']) then
    raise exception using errcode = '42501', message = 'ไม่มีสิทธิ์แก้รหัสสินค้าในใบส่งของ';
  end if;
  if why = '' then raise exception 'ใส่เหตุผลที่แก้รหัสสินค้า'; end if;
  select * into l from public.dispatch_request_lines where id = p_line_id for update;
  if not found then raise exception 'ไม่พบรายการในใบส่งของ'; end if;
  select * into r from public.dispatch_requests where id = l.request_id;
  if r.status <> 'approved' then raise exception 'แก้รหัสสินค้าได้เฉพาะใบส่งของที่อนุมัติแล้ว'; end if;
  if l.voided_at is not null then raise exception 'รายการนี้ถูกลบออกจากใบส่งของแล้ว'; end if;
  if l.qty_change_status = 'pending' then raise exception 'รายการนี้กำลังรออนุมัติการแก้จำนวน'; end if;
  if public.dispatch_line_returned_qty(l.id) > 0 then
    raise exception 'รายการนี้มีการรับคืนแล้ว ให้ลบรายการรับคืนในประวัติก่อน';
  end if;
  if p_item_id is null or p_item_id = l.item_id then raise exception 'เลือกสินค้าที่ต่างจากเดิม'; end if;
  select * into new_it from public.items where id = p_item_id;
  if not found or coalesce(new_it.active, true) = false then raise exception 'ไม่พบสินค้าที่เลือก หรือสินค้าปิดใช้งานแล้ว'; end if;
  select * into old_it from public.items where id = l.item_id;
  select * into m from public.movements where id = l.movement_id for update;
  if not found or m.deleted_at is not null then raise exception 'ไม่พบรายการตัดสต๊อกของบรรทัดนี้'; end if;

  update public.movements set deleted_at = now() where id = m.id;
  insert into public.movements (item_id, code, model, date, kind, qty, customer, doc_no, dept, sale, note, source, created_by,
    dispatch_request_id, dispatch_request_line_id)
  values (new_it.id, coalesce(new_it.code, ''), coalesce(new_it.model, ''), m.date, m.kind, m.qty, m.customer, m.doc_no, m.dept, m.sale,
    concat_ws(' · ', nullif(btrim(m.note), ''), 'แก้รหัสสินค้า เดิม ' || coalesce(old_it.model, l.model, '') || ' (' || coalesce(old_it.code, l.code, '') || ')', why),
    m.source, auth.uid(), m.dispatch_request_id, m.dispatch_request_line_id)
  returning id into mv;
  update public.dispatch_request_lines set item_id = new_it.id, code = coalesce(new_it.code, ''), model = coalesce(new_it.model, ''), movement_id = mv
  where id = l.id;
  insert into public.dispatch_line_item_changes (request_id, line_id, old_item_id, old_code, old_model, new_item_id, new_code, new_model,
    qty, old_movement_id, new_movement_id, reason, changed_by)
  values (r.id, l.id, l.item_id, coalesce(old_it.code, l.code, ''), coalesce(old_it.model, l.model, ''), new_it.id, coalesce(new_it.code, ''),
    coalesce(new_it.model, ''), m.qty, m.id, mv, why, auth.uid());
  return mv;
end $$;
revoke all on function public.change_dispatch_line_item(uuid, text, text) from public, anon;
grant execute on function public.change_dispatch_line_item(uuid, text, text) to authenticated;

do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'dispatch_line_item_changes') then
    alter publication supabase_realtime add table public.dispatch_line_item_changes;
  end if;
exception when undefined_object then null;
end $$;

commit;
