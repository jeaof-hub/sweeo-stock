-- Warehouse floor plan (3D view), 24 Dec 2026.
-- One row = one place on the floor grid: a pallet with items, a storage zone (items whose "ที่เก็บ" is that code) or a room.
-- * Positions only. Quantities on a pallet are weights: the app splits the live balance of an item over its pallets.
-- * Every reader sees the plan; admin/owner/founder change it, only through save_warehouse_slots().
-- * The plan itself is loaded with SQL and is never committed to the public repository.
begin;

create table if not exists public.warehouse_slots (
  id uuid primary key default gen_random_uuid(),
  x smallint not null check (x between 0 and 25),          -- column A = 0 … Z = 25 (west to east)
  y smallint not null check (y between 0 and 27),          -- row 0 = north wall
  w smallint not null default 1 check (w between 1 and 26),
  d smallint not null default 1 check (d between 1 and 28),
  kind text not null default 'pallet' check (kind in ('pallet','zone','room')),
  label text not null default '' check (length(label) <= 60),
  color text not null default '' check (color = '' or color ~ '^#[0-9a-fA-F]{6}$'),
  lines jsonb not null default '[]'::jsonb check (jsonb_typeof(lines) = 'array'),   -- [{"item":"r001","qty":480}], qty may be null
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id),
  check (x + w <= 26 and y + d <= 28)
);
alter table public.warehouse_slots enable row level security;
revoke all on table public.warehouse_slots from public, anon, authenticated;
grant select on table public.warehouse_slots to authenticated;
drop policy if exists warehouse_slots_read on public.warehouse_slots;
create policy warehouse_slots_read on public.warehouse_slots for select to authenticated using ((select public.is_reader()));

-- Saves one edit (move, swap, change, add, remove) as a whole.
-- p_slots: full rows; "seen" is the updated_at the editor was looking at, so nobody overwrites a newer change.
-- p_delete: [{"id": "...", "seen": "..."}]
create or replace function public.save_warehouse_slots(p_slots jsonb, p_delete jsonb default '[]'::jsonb)
returns setof public.warehouse_slots language plpgsql volatile security definer set search_path = public
as $$
declare s jsonb; l jsonb; cur public.warehouse_slots%rowtype; clean jsonb; q numeric; touched uuid[] := '{}'; sid uuid;
begin
  if not public.has_role(array['admin','owner','founder']) then
    raise exception using errcode = '42501', message = 'ไม่มีสิทธิ์แก้ผังคลัง';
  end if;
  if jsonb_typeof(p_slots) <> 'array' or jsonb_typeof(p_delete) <> 'array' or jsonb_array_length(p_slots) + jsonb_array_length(p_delete) > 400 then
    raise exception 'ข้อมูลผังคลังไม่ถูกต้อง';
  end if;
  perform pg_advisory_xact_lock(hashtext('warehouse_slots'));   -- one edit at a time, so the overlap check below holds
  for s in select * from jsonb_array_elements(p_delete) loop
    delete from public.warehouse_slots where id = (s->>'id')::uuid and updated_at = (s->>'seen')::timestamptz;
    if not found then raise exception 'มีคนแก้ผังตรงนี้ก่อนแล้ว กรุณาดูผังล่าสุดแล้วลองใหม่'; end if;
  end loop;
  for s in select * from jsonb_array_elements(p_slots) loop
    clean := '[]'::jsonb;
    for l in select * from jsonb_array_elements(coalesce(s->'lines', '[]'::jsonb)) loop
      if not exists (select 1 from public.items where id = l->>'item') then raise exception 'ไม่พบสินค้าในผังคลัง'; end if;
      if clean @> jsonb_build_array(jsonb_build_object('item', l->>'item')) then raise exception 'มีสินค้าซ้ำในพาเลทเดียวกัน'; end if;
      q := (l->>'qty')::numeric;
      if q is not null and (q < 0 or q <> trunc(q) or q > 10000000) then raise exception 'จำนวนบนพาเลทต้องเป็นจำนวนเต็ม'; end if;
      clean := clean || jsonb_build_array(jsonb_build_object('item', l->>'item', 'qty', q));
    end loop;
    sid := (s->>'id')::uuid;
    if sid is null then raise exception 'ข้อมูลผังคลังไม่ถูกต้อง'; end if;
    select * into cur from public.warehouse_slots where id = sid;
    if found then
      if cur.updated_at is distinct from (s->>'seen')::timestamptz then raise exception 'มีคนแก้ผังตรงนี้ก่อนแล้ว กรุณาดูผังล่าสุดแล้วลองใหม่'; end if;
    elsif s->>'seen' is not null then raise exception 'มีคนแก้ผังตรงนี้ก่อนแล้ว กรุณาดูผังล่าสุดแล้วลองใหม่';
    end if;
    insert into public.warehouse_slots as t (id, x, y, w, d, kind, label, color, lines, updated_at, updated_by)
    values (sid, (s->>'x')::smallint, (s->>'y')::smallint, coalesce((s->>'w')::smallint, 1), coalesce((s->>'d')::smallint, 1),
            coalesce(s->>'kind', 'pallet'), btrim(coalesce(s->>'label', '')), coalesce(s->>'color', ''), clean, clock_timestamp(), auth.uid())
    on conflict (id) do update set x = excluded.x, y = excluded.y, w = excluded.w, d = excluded.d, kind = excluded.kind,
      label = excluded.label, color = excluded.color, lines = excluded.lines, updated_at = excluded.updated_at, updated_by = excluded.updated_by;
    touched := touched || sid;
  end loop;
  if exists (select 1 from public.warehouse_slots a join public.warehouse_slots b on a.id <> b.id
             and a.x < b.x + b.w and b.x < a.x + a.w and a.y < b.y + b.d and b.y < a.y + a.d where a.id = any(touched)) then
    raise exception 'ตำแหน่งนี้มีของวางอยู่แล้ว';
  end if;
  return query select * from public.warehouse_slots where id = any(touched);
end $$;
revoke all on function public.save_warehouse_slots(jsonb, jsonb) from public, anon;
grant execute on function public.save_warehouse_slots(jsonb, jsonb) to authenticated;

do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'warehouse_slots') then
    alter publication supabase_realtime add table public.warehouse_slots;
  end if;
exception when undefined_object then null;
end $$;

commit;
