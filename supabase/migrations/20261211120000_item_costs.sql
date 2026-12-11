-- Unit cost per item, view-only for founder and owner (stock value tab).
-- Schema only. Cost rows come from the boss's inventory-age report and are loaded separately from a private
-- seed that is never committed (this repository is public).
begin;

create table if not exists public.item_costs (
  item_id text primary key references public.items(id) on delete cascade,
  unit_cost numeric(14,4) not null check (unit_cost >= 0),
  as_of date not null,
  source text not null default '',
  report_qty numeric,
  report_amount numeric,
  aged_3y_qty numeric,
  note text not null default '',
  updated_at timestamptz not null default now()
);

alter table public.item_costs enable row level security;
-- Supabase grants new public tables to anon/authenticated by default; remove every grant first.
revoke all on table public.item_costs from public, anon, authenticated;
grant select on table public.item_costs to authenticated;
drop policy if exists item_costs_founder_owner_read on public.item_costs;
create policy item_costs_founder_owner_read on public.item_costs
  for select to authenticated using (public.is_founder_or_owner());
-- No insert/update/delete policy or grant: the app cannot change costs.

commit;
