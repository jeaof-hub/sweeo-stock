-- Returns against the original delivery note line (item 5, 11 Dec 2026).
-- A return is a stock-in movement (source 'return', doc_no = TD number) plus a dispatch_returns row that links it
-- to the delivery-note line. Deleting that stock-in entry in the history undoes the return (the link is ignored
-- once its movement is soft-deleted). Recorded by admin/owner/founder, like any stock-in.
begin;

create table if not exists public.dispatch_returns (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.dispatch_requests(id) on delete restrict,
  line_id uuid not null references public.dispatch_request_lines(id) on delete restrict,
  movement_id uuid not null unique references public.movements(id) on delete restrict,
  qty integer not null check (qty > 0),
  reason text not null check (reason in ('loan','customer','claim','other')),
  note text not null default '',
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create index if not exists dispatch_returns_line_idx on public.dispatch_returns(line_id);
create index if not exists dispatch_returns_request_idx on public.dispatch_returns(request_id);

alter table public.dispatch_returns enable row level security;
revoke all on table public.dispatch_returns from public, anon, authenticated;
grant select on table public.dispatch_returns to authenticated;
drop policy if exists dispatch_returns_read on public.dispatch_returns;
create policy dispatch_returns_read on public.dispatch_returns for select to authenticated using (
  exists (select 1 from public.dispatch_requests r where r.id = request_id and (
    public.has_role(array['admin','owner','founder'])
    or (public.has_role(array['warehouse']) and r.requester_id = auth.uid())
    or (public.has_role(array['auditor']) and r.status = 'approved'))));

-- Quantity already returned on a line (live returns only).
create or replace function public.dispatch_line_returned_qty(p_line_id uuid)
returns integer language sql stable security definer set search_path = public
as $$
  select coalesce(sum(x.qty), 0)::int from public.dispatch_returns x
  join public.movements m on m.id = x.movement_id and m.deleted_at is null
  where x.line_id = p_line_id
$$;
revoke all on function public.dispatch_line_returned_qty(uuid) from public, anon;
grant execute on function public.dispatch_line_returned_qty(uuid) to authenticated;

create or replace function public.record_dispatch_return(p_line_id uuid, p_qty integer, p_reason text, p_note text, p_date date default null)
returns uuid language plpgsql volatile security definer set search_path = public
as $$
declare
  l public.dispatch_request_lines%rowtype; r public.dispatch_requests%rowtype; it public.items%rowtype;
  returned int; mv uuid; reason_th text; return_date date := coalesce(p_date, timezone('Asia/Bangkok', now())::date);
begin
  if not public.has_role(array['admin','owner','founder']) then
    raise exception using errcode = '42501', message = 'ไม่มีสิทธิ์บันทึกรับคืน';
  end if;
  if p_reason is null or p_reason not in ('loan','customer','claim','other') then raise exception 'เลือกเหตุผลการรับคืน'; end if;
  if p_qty is null or p_qty < 1 then raise exception 'จำนวนรับคืนต้องเป็นจำนวนเต็มมากกว่า 0'; end if;
  if return_date > timezone('Asia/Bangkok', now())::date then raise exception 'วันที่รับคืนต้องไม่เป็นวันในอนาคต'; end if;
  select * into l from public.dispatch_request_lines where id = p_line_id for update;
  if not found then raise exception 'ไม่พบรายการในใบส่งของ'; end if;
  select * into r from public.dispatch_requests where id = l.request_id;
  if r.status <> 'approved' then raise exception 'รับคืนได้เฉพาะใบส่งของที่อนุมัติแล้ว'; end if;
  if l.voided_at is not null then raise exception 'รายการนี้ถูกลบออกจากใบส่งของแล้ว'; end if;
  returned := public.dispatch_line_returned_qty(p_line_id);
  if p_qty > coalesce(l.approved_qty, 0) - returned then
    raise exception 'รับคืนได้ไม่เกิน % ชิ้น (ส่งไป % คืนแล้ว %)', coalesce(l.approved_qty,0) - returned, coalesce(l.approved_qty,0), returned;
  end if;
  select * into it from public.items where id = l.item_id;
  reason_th := case p_reason when 'loan' then 'คืนของยืม/ตัวอย่าง' when 'customer' then 'ลูกค้าคืน' when 'claim' then 'เคลม/เปลี่ยน' else 'อื่น ๆ' end;
  insert into public.movements (item_id, code, model, date, kind, qty, customer, doc_no, dept, sale, note, source, created_by)
  values (l.item_id, coalesce(it.code, l.code, ''), coalesce(it.model, l.model, ''), return_date, 'in', p_qty, r.customer,
    coalesce(r.delivery_note_no, ''), r.dept, r.sale,
    'รับคืนจาก ' || coalesce(r.delivery_note_no, 'ใบส่งของ') || ' · ' || reason_th || case when btrim(coalesce(p_note,'')) <> '' then ' · ' || btrim(p_note) else '' end,
    'return', auth.uid())
  returning id into mv;
  insert into public.dispatch_returns (request_id, line_id, movement_id, qty, reason, note, created_by)
  values (r.id, l.id, mv, p_qty, p_reason, btrim(coalesce(p_note,'')), auth.uid());
  return mv;
end $$;
revoke all on function public.record_dispatch_return(uuid, integer, text, text, date) from public, anon;
grant execute on function public.record_dispatch_return(uuid, integer, text, text, date) to authenticated;

-- A line that already has returns cannot be voided or cut below the returned quantity.
create or replace function public.guard_dispatch_line_returns()
returns trigger language plpgsql security definer set search_path = public
as $$
declare returned int := public.dispatch_line_returned_qty(new.id);
begin
  if returned = 0 then return new; end if;
  if new.voided_at is not null and old.voided_at is null then
    raise exception 'รายการนี้มีการรับคืนแล้ว % ชิ้น ให้ลบรายการรับคืนในประวัติก่อน', returned;
  end if;
  if coalesce(new.approved_qty, 0) < returned then
    raise exception 'จำนวนใหม่ต้องไม่น้อยกว่าที่รับคืนแล้ว (% ชิ้น)', returned;
  end if;
  return new;
end $$;
revoke all on function public.guard_dispatch_line_returns() from public, anon, authenticated;
drop trigger if exists dispatch_line_returns_guard on public.dispatch_request_lines;
create trigger dispatch_line_returns_guard before update of voided_at, approved_qty on public.dispatch_request_lines
for each row execute function public.guard_dispatch_line_returns();

do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'dispatch_returns') then
    alter publication supabase_realtime add table public.dispatch_returns;
  end if;
exception when undefined_object then null;
end $$;

-- ---------- Smoke tests (rolled back; no TD number is consumed) ----------
do $$
declare boss uuid; wh uuid; line public.dispatch_request_lines%rowtype; mv uuid; bal_before numeric; bal_after numeric; msg text;
begin
  select user_id into boss from public.staff where role in ('founder','owner') and is_active order by role limit 1;
  select user_id into wh from public.staff where role = 'warehouse' and is_active limit 1;
  select l.* into line from public.dispatch_request_lines l join public.dispatch_requests r on r.id = l.request_id
  where r.status = 'approved' and l.voided_at is null and l.approved_qty >= 2 order by r.created_at desc limit 1;
  if boss is null or line.id is null then raise exception 'smoke: fixtures missing'; end if;
  begin
    select coalesce(sum(case when kind='in' then qty else -qty end),0) into bal_before from public.movements where item_id = line.item_id and deleted_at is null;
    perform set_config('request.jwt.claim.sub', boss::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', boss, 'role', 'authenticated')::text, true);
    mv := public.record_dispatch_return(line.id, 1, 'loan', 'smoke');
    select coalesce(sum(case when kind='in' then qty else -qty end),0) into bal_after from public.movements where item_id = line.item_id and deleted_at is null;
    if bal_after <> bal_before + 1 then raise exception 'smoke: balance did not rise by 1'; end if;
    if public.dispatch_line_returned_qty(line.id) < 1 then raise exception 'smoke: returned qty'; end if;
    begin
      perform public.record_dispatch_return(line.id, line.approved_qty::int, 'customer', '');
      raise exception 'smoke: over-return accepted';
    exception when raise_exception then
      if sqlerrm not like 'รับคืนได้ไม่เกิน%' then raise; end if;
    end;
    begin
      update public.dispatch_request_lines set voided_at = now() where id = line.id;
      raise exception 'smoke: void with returns accepted';
    exception when raise_exception then
      if sqlerrm not like 'รายการนี้มีการรับคืนแล้ว%' then raise; end if;
    end;
    if wh is not null then
      perform set_config('request.jwt.claim.sub', wh::text, true);
      perform set_config('request.jwt.claims', json_build_object('sub', wh, 'role', 'authenticated')::text, true);
      begin
        perform public.record_dispatch_return(line.id, 1, 'loan', '');
        raise exception 'smoke: warehouse accepted';
      exception when insufficient_privilege then null;
      end;
    end if;
    raise exception 'smoke_rollback';
  exception when raise_exception then
    if sqlerrm <> 'smoke_rollback' then raise; end if;
  end;
  if exists (select 1 from public.dispatch_returns) then raise exception 'smoke: rollback failed'; end if;
end $$;

commit;
