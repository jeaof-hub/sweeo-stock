-- One delivery note may list the same product more than once when the purposes differ,
-- e.g. 200 pcs sold plus 100 pcs as a free gift. The same product with the same purpose
-- stays one line (change its quantity instead). Safe to run repeatedly.
-- Requires 31_dispatch_line_additions.sql and 20261103100000_owner_founder_auto_approve_addition.sql.
begin;

drop index if exists public.dispatch_lines_active_item_idx;
create unique index if not exists dispatch_lines_active_item_purpose_idx
  on public.dispatch_request_lines(request_id,item_id,purpose) where voided_at is null;
drop index if exists public.dispatch_line_additions_pending_item_idx;
create unique index if not exists dispatch_line_additions_pending_item_purpose_idx
  on public.dispatch_line_additions(request_id,item_id,purpose) where status='pending';

create or replace function public.request_dispatch_line_addition(
  p_request_id uuid,p_item_id text,p_qty numeric,p_purpose text,p_return_required boolean,p_line_note text
) returns uuid language plpgsql volatile security definer set search_path=public as $$
declare
  actor_role text;
  request_row public.dispatch_requests%rowtype;
  item_row public.items%rowtype;
  new_id uuid;
  new_line_id uuid;
  new_movement_id uuid;
  purpose_value text;
  available numeric;
  addition_row jsonb;
begin
  select role into actor_role from public.staff where user_id=auth.uid() and is_active;
  if actor_role is null or actor_role not in ('founder','owner','admin') then
    raise exception using errcode='42501',message='ไม่มีสิทธิ์เพิ่มสินค้าในใบที่อนุมัติแล้ว';
  end if;
  if p_qty is null or p_qty<=0 or p_qty<>trunc(p_qty) then raise exception 'จำนวนต้องเป็นจำนวนเต็มบวก'; end if;
  purpose_value:=coalesce(nullif(trim(p_purpose),''),'sale');
  if purpose_value not in ('sale','gift','claim','other') then raise exception 'วัตถุประสงค์ไม่ถูกต้อง'; end if;

  select * into request_row from public.dispatch_requests where id=p_request_id for update;
  if not found or request_row.status<>'approved' then raise exception 'เพิ่มสินค้าได้เฉพาะใบที่อนุมัติแล้ว'; end if;
  select * into item_row from public.items where id=p_item_id and active for update;
  if not found then raise exception 'ไม่พบสินค้าหรือสินค้าถูกปิดใช้งาน'; end if;
  if exists(select 1 from public.dispatch_request_lines where request_id=p_request_id and item_id=p_item_id and purpose=purpose_value and voided_at is null) then
    raise exception 'สินค้านี้ในวัตถุประสงค์เดียวกันมีอยู่ในใบแล้ว หากต้องการเปลี่ยนจำนวนให้ใช้ "แก้ไขจำนวน"';
  end if;
  if exists(select 1 from public.dispatch_line_additions where request_id=p_request_id and item_id=p_item_id and purpose=purpose_value and status='pending') then
    raise exception 'สินค้านี้ในวัตถุประสงค์เดียวกันกำลังรออนุมัติการเพิ่มในใบนี้อยู่แล้ว';
  end if;

  -- Admin keeps the proposal-only path: no line, movement, or stock change yet.
  if actor_role='admin' then
    insert into public.dispatch_line_additions(request_id,item_id,qty,purpose,return_required,line_note,requested_by)
    values(p_request_id,p_item_id,p_qty,purpose_value,coalesce(p_return_required,false),left(trim(coalesce(p_line_note,'')),300),auth.uid())
    returning id into new_id;
    insert into public.stock_audit(actor_id,entity,entity_id,action,before_data,after_data)
    select auth.uid(),'dispatch_line_additions',new_id::text,'request_add_line',null,
      to_jsonb(a)||jsonb_build_object('delivery_note_no',request_row.delivery_note_no,'code',item_row.code,'model',item_row.model)
    from public.dispatch_line_additions a where a.id=new_id;
    return new_id;
  end if;

  -- Founder/owner: validate available stock and apply the new line atomically.
  select item_row.opening+coalesce(sum(case when m.kind='in' then m.qty else -m.qty end),0) into available
  from public.movements m where m.item_id=p_item_id and m.deleted_at is null;
  if p_qty>available then
    raise exception using errcode='23514',message='ยอดคงเหลือไม่พอสำหรับเพิ่มสินค้า';
  end if;

  insert into public.dispatch_request_lines(request_id,item_id,code,model,requested_qty,approved_qty,purpose,return_required,line_note)
  values(p_request_id,p_item_id,item_row.code,item_row.model,p_qty,p_qty,purpose_value,coalesce(p_return_required,false),left(trim(coalesce(p_line_note,'')),300))
  returning id into new_line_id;
  insert into public.movements(item_id,code,model,date,kind,qty,customer,doc_no,dept,sale,note,source,
    created_by,dispatch_request_id,dispatch_request_line_id)
  values(p_item_id,item_row.code,item_row.model,request_row.document_date,'out',p_qty,
    request_row.customer,request_row.doc_no,request_row.dept,request_row.sale,request_row.note,'request',
    auth.uid(),request_row.id,new_line_id) returning id into new_movement_id;
  update public.dispatch_request_lines set movement_id=new_movement_id where id=new_line_id;
  insert into public.dispatch_line_additions(
    request_id,item_id,qty,purpose,return_required,line_note,status,requested_by,reviewed_by,reviewed_at,line_id
  ) values(
    p_request_id,p_item_id,p_qty,purpose_value,coalesce(p_return_required,false),left(trim(coalesce(p_line_note,'')),300),
    'approved',auth.uid(),auth.uid(),now(),new_line_id
  ) returning id,to_jsonb(dispatch_line_additions.*) into new_id,addition_row;
  update public.dispatch_requests set updated_at=now() where id=request_row.id;
  insert into public.stock_audit(actor_id,entity,entity_id,action,before_data,after_data)
  values(auth.uid(),'dispatch_line_additions',new_id::text,'approve_add_line',null,
    addition_row||jsonb_build_object(
      'delivery_note_no',request_row.delivery_note_no,'code',item_row.code,'model',item_row.model,
      'movement_id',new_movement_id,'auto_approved',true,'actor_role',actor_role
    ));
  return new_id;
end $$;

create or replace function public.approve_dispatch_line_addition(p_addition_id uuid)
returns uuid language plpgsql volatile security definer set search_path=public as $$
declare actor_role text; target public.dispatch_line_additions%rowtype; request_row public.dispatch_requests%rowtype;
  item_row public.items%rowtype; available numeric; new_line_id uuid; new_movement_id uuid; after_row jsonb;
begin
  select role into actor_role from public.staff where user_id=auth.uid() and is_active;
  if actor_role is null or actor_role not in ('founder','owner','admin') then
    raise exception using errcode='42501',message='ไม่มีสิทธิ์อนุมัติการเพิ่มสินค้า';
  end if;
  select * into target from public.dispatch_line_additions where id=p_addition_id for update;
  if not found or target.status<>'pending' then raise exception 'รายการนี้ไม่ได้รออนุมัติการเพิ่มสินค้า'; end if;
  if target.requested_by=auth.uid() then
    raise exception using errcode='42501',message='ผู้เพิ่มสินค้าไม่สามารถอนุมัติรายการของตนเอง';
  end if;
  select * into request_row from public.dispatch_requests where id=target.request_id for update;
  if request_row.status<>'approved' then raise exception 'ใบนี้ไม่อยู่ในสถานะที่เพิ่มสินค้าได้'; end if;
  select * into item_row from public.items where id=target.item_id and active for update;
  if not found then raise exception 'ไม่พบสินค้าหรือสินค้าถูกปิดใช้งาน'; end if;
  if exists(select 1 from public.dispatch_request_lines where request_id=target.request_id and item_id=target.item_id and purpose=target.purpose and voided_at is null) then
    raise exception 'สินค้านี้ในวัตถุประสงค์เดียวกันมีอยู่ในใบแล้ว หากต้องการเปลี่ยนจำนวนให้ใช้ "แก้ไขจำนวน"';
  end if;
  select item_row.opening+coalesce(sum(case when m.kind='in' then m.qty else -m.qty end),0) into available
  from public.movements m where m.item_id=target.item_id and m.deleted_at is null;
  if target.qty>available then
    raise exception using errcode='23514',message='ยอดคงเหลือไม่พอสำหรับอนุมัติการเพิ่มสินค้า';
  end if;

  insert into public.dispatch_request_lines(request_id,item_id,code,model,requested_qty,approved_qty,purpose,return_required,line_note)
  values(target.request_id,target.item_id,item_row.code,item_row.model,target.qty,target.qty,target.purpose,target.return_required,target.line_note)
  returning id into new_line_id;
  insert into public.movements(item_id,code,model,date,kind,qty,customer,doc_no,dept,sale,note,source,
    created_by,dispatch_request_id,dispatch_request_line_id)
  values(target.item_id,item_row.code,item_row.model,request_row.document_date,'out',target.qty,
    request_row.customer,request_row.doc_no,request_row.dept,request_row.sale,request_row.note,'request',
    auth.uid(),request_row.id,new_line_id) returning id into new_movement_id;
  update public.dispatch_request_lines set movement_id=new_movement_id where id=new_line_id;
  update public.dispatch_line_additions set status='approved',reviewed_by=auth.uid(),reviewed_at=now(),line_id=new_line_id
  where id=target.id returning to_jsonb(dispatch_line_additions.*) into after_row;
  update public.dispatch_requests set updated_at=now() where id=request_row.id;
  insert into public.stock_audit(actor_id,entity,entity_id,action,before_data,after_data)
  values(auth.uid(),'dispatch_line_additions',target.id::text,'approve_add_line',to_jsonb(target),
    after_row||jsonb_build_object('delivery_note_no',request_row.delivery_note_no,'code',item_row.code,'model',item_row.model,'movement_id',new_movement_id));
  return new_line_id;
end $$;

revoke all on function public.request_dispatch_line_addition(uuid,text,numeric,text,boolean,text),
  public.approve_dispatch_line_addition(uuid) from public,anon;
grant execute on function public.request_dispatch_line_addition(uuid,text,numeric,text,boolean,text),
  public.approve_dispatch_line_addition(uuid) to authenticated;

-- Rollback smoke test: one product twice with different purposes is accepted and the
-- same purpose twice is still refused.
do $$
declare req uuid; itm text; refused boolean:=false;
begin
  -- Uses an existing approved delivery note so no new TD number is consumed.
  select r.id into req from public.dispatch_requests r where r.status='approved' order by r.created_at desc limit 1;
  select i.id into itm from public.items i where i.active and req is not null
    and not exists(select 1 from public.dispatch_request_lines l where l.request_id=req and l.item_id=i.id)
  order by i.id limit 1;
  if req is null or itm is null then raise notice 'SWEEO_ITEM_PURPOSE_TEST=SKIP'; return; end if;
  begin
    insert into public.dispatch_request_lines(request_id,item_id,requested_qty,approved_qty,purpose)
    values(req,itm,2,2,'sale'),(req,itm,1,1,'gift');
    begin
      insert into public.dispatch_request_lines(request_id,item_id,requested_qty,approved_qty,purpose) values(req,itm,1,1,'sale');
    exception when unique_violation then refused:=true; end;
    if not refused then raise exception 'same product and purpose accepted twice'; end if;
    raise exception 'SWEEO_ROLLBACK_ITEM_PURPOSE';
  exception when raise_exception then
    if sqlerrm<>'SWEEO_ROLLBACK_ITEM_PURPOSE' then raise; end if;
    raise notice 'SWEEO_ITEM_PURPOSE_TEST=PASS';
  end;
end $$;

commit;
