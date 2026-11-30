-- =====================================================================
--  Atualização: fotos reais da carta (condição) — ícone de câmera na loja
--  Rode UMA vez em: Supabase → SQL Editor → (Role: postgres) → Run
--  Pode rodar de novo sem problemas.
-- =====================================================================
create or replace function public._photos_ok(p jsonb) returns boolean
language sql immutable as $$
  select jsonb_typeof(p) = 'array' and jsonb_array_length(p) <= 8 and coalesce((
    select bool_and(jsonb_typeof(e) = 'string'
                    and (e #>> '{}') ~ '^https://[^\s"''<>()\\]+$'
                    and char_length(e #>> '{}') <= 400)
    from jsonb_array_elements(p) e), true);
$$;

alter table public.products add column if not exists photos jsonb not null default '[]'::jsonb;
alter table public.products drop constraint if exists products_photos_check;
alter table public.products add constraint products_photos_check check (public._photos_ok(photos));
