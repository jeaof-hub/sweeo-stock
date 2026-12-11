-- Automatic average monthly demand and reorder point (ROP), refreshed nightly.
-- Decided by Aof on 11 Dec 2026: computed values replace the hand-set items.avg_month / items.rop wherever an
-- item has history; the hand-set values remain as the fallback for items with no history.
--
-- Method (same as the Plan Order workbook):
--   window      = last 12 complete calendar months (Bangkok), never before the first dated movement month
--   item span   = whole window if the item had opening stock, else from its first dated movement month;
--                 items with no opening stock and no movements keep their hand-set values
--   demand      = outbound movements, excluding stock adjustments and internal names (STOCK ADJUST, Rework, test …)
--   avg/month   = (dated demand + undated demand) / months in span
--                 The 364 undated rows imported from the "2026 - GoodsDelivery" sheet (Jan–Sep 2026) count while
--                 the window still covers Jan–Sep 2026; their month is unknown, so they cannot be bucketed.
--   SD/month    = population SD of the dated monthly totals (zero-filled), scaled by total ÷ dated demand;
--                 if an item only has undated demand, SD = avg (coefficient of variation 1)
--   ROP         = ceil(avg × lead time + Z × SD × √lead time), lead time 2 months, Z 1.65; 0 when avg is 0
begin;

create table if not exists public.demand_settings (
  id boolean primary key default true check (id),
  window_months int not null default 12 check (window_months between 1 and 36),
  lead_time_months numeric not null default 2 check (lead_time_months > 0),
  z numeric not null default 1.65 check (z >= 0),
  undated_period_start date not null default '2026-01-01',
  undated_period_end date not null default '2026-09-30',
  updated_at timestamptz not null default now()
);
insert into public.demand_settings (id) values (true) on conflict (id) do nothing;

create table if not exists public.item_demand (
  item_id text primary key references public.items(id) on delete cascade,
  avg_month numeric not null,
  sd_month numeric not null,
  rop numeric not null,
  months int not null,
  dated_qty numeric not null,
  undated_qty numeric not null,
  window_start date not null,
  window_end date not null,
  computed_at timestamptz not null default now()
);

alter table public.demand_settings enable row level security;
alter table public.item_demand enable row level security;
revoke all on table public.demand_settings, public.item_demand from public, anon, authenticated;
grant select on table public.demand_settings, public.item_demand to authenticated;
drop policy if exists demand_settings_read on public.demand_settings;
create policy demand_settings_read on public.demand_settings for select to authenticated using (public.is_reader());
drop policy if exists item_demand_read on public.item_demand;
create policy item_demand_read on public.item_demand for select to authenticated using (public.is_reader());

create or replace function public.refresh_item_demand()
returns int language plpgsql volatile security definer set search_path = public
as $$
declare
  st public.demand_settings%rowtype;
  cur_month date := date_trunc('month', timezone('Asia/Bangkok', now()))::date;
  first_month date;
  ws date; we date;
  use_undated boolean;
  n int;
begin
  select * into st from public.demand_settings where id;
  select date_trunc('month', min(date))::date into first_month from public.movements where deleted_at is null and date is not null;
  we := cur_month;                                             -- exclusive: the current month is incomplete
  ws := greatest(coalesce(first_month, cur_month), (cur_month - make_interval(months => st.window_months))::date);
  if ws >= we then return 0; end if;
  use_undated := ws <= st.undated_period_end and we > st.undated_period_start;

  drop table if exists _demand;

  create temp table _demand on commit drop as
  with months as (
    select generate_series(ws, we - interval '1 month', interval '1 month')::date m
  ), counted as (
    select m.item_id, m.date, m.qty from public.movements m
    where m.deleted_at is null and m.kind = 'out'
      and lower(btrim(coalesce(m.source,''))) <> 'adjustment'
      and lower(btrim(coalesce(m.dept,''))) <> 'stock adjust'
      and not exists (select 1 from public.customers c where c.kind = 'internal' and public.customer_key(c.name) = public.customer_key(m.customer))
      and ((m.date >= ws and m.date < we) or (m.date is null and use_undated))
  ), item_start as (
    select item_id, date_trunc('month', min(date))::date fm from public.movements
    where deleted_at is null and date is not null group by item_id
  ), spans as (
    select i.id item_id,
      case when coalesce(i.opening,0) > 0 or s.fm is null then ws else greatest(s.fm, ws) end span_start
    from public.items i left join item_start s on s.item_id = i.id
    where i.active
      -- no history at all (no opening stock, no movement): keep the hand-set values
      and (coalesce(i.opening,0) > 0 or s.fm is not null or exists (select 1 from counted c where c.item_id = i.id))
  ), monthly as (
    select sp.item_id, mo.m, coalesce(sum(c.qty) filter (where c.date is not null), 0) q
    from spans sp join months mo on mo.m >= sp.span_start
    left join counted c on c.item_id = sp.item_id and c.date >= mo.m and c.date < mo.m + interval '1 month'
    group by sp.item_id, mo.m
  ), stats as (
    select mo.item_id, count(*)::int months, sum(mo.q) dated, stddev_pop(mo.q) sd_dated,
      coalesce((select sum(c.qty) from counted c where c.item_id = mo.item_id and c.date is null), 0) undated
    from monthly mo group by mo.item_id
  )
  select item_id, months, dated, undated,
    (dated + undated) / months avg_m,
    case when dated > 0 then coalesce(sd_dated,0) * (dated + undated) / dated
         else (dated + undated) / months end sd_m
  from stats where months > 0;

  delete from public.item_demand d where not exists (select 1 from _demand x where x.item_id = d.item_id);
  insert into public.item_demand (item_id, avg_month, sd_month, rop, months, dated_qty, undated_qty, window_start, window_end, computed_at)
  select item_id, round(avg_m, 1), round(sd_m, 1),
    case when avg_m > 0 then ceil(avg_m * st.lead_time_months + st.z * sd_m * sqrt(st.lead_time_months)) else 0 end,
    months, dated, undated, ws, (we - interval '1 day')::date, now()
  from _demand
  on conflict (item_id) do update set avg_month = excluded.avg_month, sd_month = excluded.sd_month, rop = excluded.rop,
    months = excluded.months, dated_qty = excluded.dated_qty, undated_qty = excluded.undated_qty,
    window_start = excluded.window_start, window_end = excluded.window_end, computed_at = excluded.computed_at;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.refresh_item_demand() from public, anon, authenticated;

-- Dashboard reorder list uses the computed ROP when present (patched in place so the rest of the live function is kept).
do $$
declare src text := pg_get_functiondef('public.dashboard_summary()'::regprocedure); fixed text;
begin
  if src like '%item_demand%' then return; end if;
  if (length(src) - length(replace(src, 'i.rop, i.sort_order', ''))) / length('i.rop, i.sort_order') <> 1
     or (length(src) - length(replace(src, 'left join public.movements m on m.item_id=i.id and m.deleted_at is null', ''))) / length('left join public.movements m on m.item_id=i.id and m.deleted_at is null') <> 1
     or src !~ 'group by i\.id\M' then
    raise exception 'dashboard_summary changed since review; patch it by hand';
  end if;
  fixed := replace(src, 'i.rop, i.sort_order', 'coalesce(d.rop, i.rop) as rop, i.sort_order');
  fixed := replace(fixed, 'left join public.movements m on m.item_id=i.id and m.deleted_at is null',
                          'left join public.movements m on m.item_id=i.id and m.deleted_at is null left join public.item_demand d on d.item_id=i.id');
  fixed := regexp_replace(fixed, 'group by i\.id\M', 'group by i.id, d.rop');
  execute fixed;
end $$;

-- Nightly refresh at 01:05 Bangkok (18:05 UTC).
do $$
begin
  if exists (select 1 from cron.job where jobname = 'sweeo-item-demand') then perform cron.unschedule('sweeo-item-demand'); end if;
  perform cron.schedule('sweeo-item-demand', '5 18 * * *', $cron$select public.refresh_item_demand();$cron$);
end $$;

do $$
declare n int;
begin
  n := public.refresh_item_demand();
  if n < 1 then raise exception 'item demand refresh produced no rows'; end if;
  if exists (select 1 from public.item_demand where avg_month < 0 or rop < 0 or months < 1) then raise exception 'item demand produced invalid values'; end if;
end $$;

commit;
