-- Retail-dealer price tiers (ผู้ค้ารายย่อย) on the price list: list price, 1-2 cartons, 3+ cartons.
-- Schema only. Price values are loaded separately from the private price file and never committed.
-- Visibility is unchanged: founder/owner read only (RLS from 33_price_list.sql); the app still cannot write.
begin;

alter table public.price_list
  add column if not exists retail_pack text,
  add column if not exists retail_list_price numeric(12,2),
  add column if not exists retail_t1_ex_vat numeric(12,2),
  add column if not exists retail_t1_in_vat numeric(12,2),
  add column if not exists retail_t2_ex_vat numeric(12,2),
  add column if not exists retail_t2_in_vat numeric(12,2),
  add column if not exists retail_source text;

comment on column public.price_list.retail_t1_ex_vat is 'Retail dealer price, 1-2 cartons, ex VAT';
comment on column public.price_list.retail_t2_ex_vat is 'Retail dealer price, 3 cartons or more, ex VAT';

commit;
