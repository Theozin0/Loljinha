-- =====================================================================
--  Atualização: promoções com desconto (preço "de" riscado + selo -X%)
--  Rode UMA vez em: Supabase → SQL Editor → (Role: postgres) → Run
--  Pode rodar de novo sem problemas.
-- =====================================================================
-- compare_at_cents = preço original (riscado). O cliente sempre paga price_cents,
-- que continua sendo calculado no servidor ao fechar o pedido.
alter table public.products add column if not exists compare_at_cents integer;
alter table public.products drop constraint if exists products_compare_at_check;
alter table public.products add constraint products_compare_at_check
  check (compare_at_cents is null or (compare_at_cents > price_cents and compare_at_cents <= 100000000));
