-- After an undo (migration 48) the requester must also get the second result on LINE.
-- Before this, "on conflict do nothing" dropped it because the first result row already used the unique key.
-- Same function as migration 48 plus one update; permissions and checks are unchanged.
begin;

create or replace function public.undo_dispatch_decision(p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  actor uuid := auth.uid();
  target public.dispatch_requests%rowtype;
  new_status text; notified boolean;
begin
  if actor is null or not exists(select 1 from public.staff s where s.user_id=actor and s.is_active) then
    raise exception using errcode='42501', message='ไม่มีสิทธิ์ย้อนกลับรายการนี้';
  end if;
  select * into target from public.dispatch_requests where id=p_request_id for update;
  if not found or target.status<>'approved' or target.decided_by is distinct from actor then
    raise exception using errcode='42501', message='ย้อนกลับได้เฉพาะใบที่คุณเป็นผู้อนุมัติหรือบันทึกเอง';
  end if;
  if target.decided_at is null or target.decided_at < now() - interval '5 minutes' then
    raise exception 'เกิน 5 นาทีแล้ว ย้อนกลับไม่ได้ ให้ใช้ลบรายการในใบส่งของแทน';
  end if;
  if exists(select 1 from public.dispatch_request_lines l where l.request_id=target.id
            and (l.invoice_id is not null or l.no_invoice_reason is not null or l.voided_at is not null
                 or l.qty_change_status is not null))
     or exists(select 1 from public.dispatch_returns r where r.request_id=target.id)
     or exists(select 1 from public.dispatch_line_additions a where a.request_id=target.id)
     or exists(select 1 from public.dispatch_line_item_changes c where c.request_id=target.id) then
    raise exception 'ใบนี้มีการแก้ไข รับคืน หรือผูก INV แล้ว ย้อนกลับไม่ได้';
  end if;

  -- soft-delete the stock deduction (guard_movement_update stamps deleted_at/deleted_by)
  update public.movements set deleted_at=now()
   where dispatch_request_id=target.id and deleted_at is null;

  new_status := case when target.requester_id=actor then 'cancelled' else 'pending' end;
  insert into public.stock_audit(actor_id, entity, entity_id, action, before_data, after_data)
  select actor, 'dispatch_lines', l.id::text, 'undo_decision', to_jsonb(l),
         jsonb_build_object('model', l.model, 'code', l.code, 'delivery_note_no', target.delivery_note_no,
                            'request_status', new_status, 'qty_returned_to_stock', l.approved_qty)
    from public.dispatch_request_lines l where l.request_id=target.id;

  if new_status='cancelled' then
    update public.dispatch_requests set status='cancelled', updated_at=now() where id=target.id;
  else
    update public.dispatch_request_lines set approved_qty=null, movement_id=null where request_id=target.id;
    update public.dispatch_requests set status='pending', decided_by=null, decided_at=null, updated_at=now()
     where id=target.id;
  end if;

  select exists(select 1 from public.notification_outbox o
                 where o.request_id=target.id and o.kind='result' and o.recipient_user_id is not null)
    into notified;

  -- A request that goes back to "pending" gets a new decision later. Give the old result notice a reference time,
  -- so the unique key (request, recipient, kind, ref) lets the new result be queued and sent as well.
  if new_status='pending' then
    update public.notification_outbox set ref_at=clock_timestamp()
     where request_id=target.id and kind='result' and ref_at is null;
  end if;

  return jsonb_build_object('status', new_status, 'delivery_note_no', target.delivery_note_no,
                            'requester_notified', notified);
end $$;

revoke all on function public.undo_dispatch_decision(uuid) from public, anon;
grant execute on function public.undo_dispatch_decision(uuid) to authenticated;

commit;
