-- Approve/reject quantity changes and added products from LINE (item 6, 11 Dec 2026).
-- The LINE webhook (service role) calls line_review_revision_as(), which runs the same approve/reject RPCs the web
-- app uses, as the linked staff member, so every permission rule (role, requester ≠ approver, stock check) applies.
begin;

alter table public.line_action_sessions drop constraint if exists line_action_sessions_action_check;
alter table public.line_action_sessions add constraint line_action_sessions_action_check
  check (action in ('approve','reject','rev_approve','rev_reject'));
alter table public.line_action_sessions add column if not exists ref_kind text check (ref_kind in ('qty_change','add_line'));
alter table public.line_action_sessions add column if not exists ref_id uuid;

create or replace function public.line_review_revision_as(p_actor uuid, p_kind text, p_ref uuid, p_approve boolean, p_reason text default null)
returns text language plpgsql volatile security definer set search_path = public
as $$
declare note_no text;
begin
  if auth.role() <> 'service_role' then raise exception using errcode = '42501', message = 'service role required'; end if;
  if not exists (select 1 from public.staff where user_id = p_actor and is_active and role in ('founder','owner','admin')) then
    raise exception using errcode = '42501', message = 'บัญชีนี้ไม่มีสิทธิ์อนุมัติ';
  end if;
  if p_kind = 'qty_change' then
    select r.delivery_note_no into note_no from public.dispatch_request_lines l join public.dispatch_requests r on r.id = l.request_id where l.id = p_ref;
  elsif p_kind = 'add_line' then
    select r.delivery_note_no into note_no from public.dispatch_line_additions a join public.dispatch_requests r on r.id = a.request_id where a.id = p_ref;
  else
    raise exception 'ไม่รู้จักประเภทรายการ';
  end if;
  if not found then raise exception 'ไม่พบรายการนี้'; end if;
  -- Act as the linked staff member for the rest of this call.
  perform set_config('request.jwt.claim.sub', p_actor::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_actor, 'role', 'authenticated')::text, true);
  if p_kind = 'qty_change' and p_approve then perform public.approve_dispatch_line_qty_change(p_ref);
  elsif p_kind = 'qty_change' then perform public.reject_dispatch_line_qty_change(p_ref, p_reason);
  elsif p_approve then perform public.approve_dispatch_line_addition(p_ref);
  else perform public.reject_dispatch_line_addition(p_ref, p_reason);
  end if;
  return coalesce(note_no, '');
end $$;
revoke all on function public.line_review_revision_as(uuid, text, uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.line_review_revision_as(uuid, text, uuid, boolean, text) to service_role;

-- Pending revisions the actor may review (not their own request), newest first, for the "รออนุมัติ" menu.
create or replace function public.line_pending_revisions(p_actor uuid)
returns table(kind text, ref_id uuid, request_id uuid, delivery_note_no text, customer text, item_name text,
  from_qty numeric, to_qty numeric, purpose text, reason text, requester_name text, requested_at timestamptz)
language sql stable security definer set search_path = public
as $$
  with actor as (select user_id from public.staff where user_id = p_actor and is_active and role in ('founder','owner','admin'))
  select * from (
    select 'qty_change'::text, l.id, r.id, r.delivery_note_no, r.customer, coalesce(nullif(i.model,''), i.code, l.item_id),
      l.approved_qty, l.qty_change_requested_qty, l.purpose, coalesce(l.qty_change_reason,''), coalesce(s.name,'–'), l.qty_change_requested_at
    from public.dispatch_request_lines l join public.dispatch_requests r on r.id = l.request_id
    left join public.items i on i.id = l.item_id left join public.staff s on s.user_id = l.qty_change_requested_by
    where l.qty_change_status = 'pending' and l.voided_at is null and l.qty_change_requested_by <> p_actor and exists (select 1 from actor)
    union all
    select 'add_line', a.id, r.id, r.delivery_note_no, r.customer, coalesce(nullif(i.model,''), i.code, a.item_id),
      null, a.qty, a.purpose, coalesce(a.line_note,''), coalesce(s.name,'–'), a.requested_at
    from public.dispatch_line_additions a join public.dispatch_requests r on r.id = a.request_id
    left join public.items i on i.id = a.item_id left join public.staff s on s.user_id = a.requested_by
    where a.status = 'pending' and a.requested_by <> p_actor and exists (select 1 from actor)
  ) x order by 12 desc limit 10
$$;
revoke all on function public.line_pending_revisions(uuid) from public, anon, authenticated;
grant execute on function public.line_pending_revisions(uuid) to service_role;

commit;
