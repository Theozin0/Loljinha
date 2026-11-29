-- =====================================================================
--  Atualização: opção "Retirar em mãos" (Jundiaí e Várzea Paulista)
--  Rode UMA vez em: Supabase → SQL Editor → (Role: postgres) → Run
--  Pode rodar de novo sem problemas.
-- =====================================================================
alter table public.orders add column if not exists delivery text not null default 'entrega';
alter table public.orders drop constraint if exists orders_delivery_check;
alter table public.orders add constraint orders_delivery_check check (delivery in ('entrega', 'retirada'));

create or replace function public._public_order(o public.orders) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'code', o.code, 'status', o.status, 'created_at', o.created_at, 'items', o.items,
    'subtotal_cents', o.subtotal_cents, 'free_shipping', o.free_shipping,
    'shipping_cents', case when o.free_shipping then 0 else o.shipping_cents end,
    'total_cents', case when o.free_shipping then o.subtotal_cents
                        when o.shipping_cents is null then null
                        else o.subtotal_cents + o.shipping_cents end,
    'admin_note', o.admin_note, 'city', o.city, 'state', o.state, 'delivery', o.delivery);
$$;

create or replace function public.place_order(p_customer jsonb, p_items jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  c_name text; c_phone text; c_email text; c_cep text; c_street text; c_number text;
  c_complement text; c_district text; c_city text; c_state text; c_notes text; c_delivery text; pickup boolean;
  digits text; rec record; p public.products; items jsonb := '[]'::jsonb; subtotal int := 0;
  free boolean; new_code text; alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; b bytea; o public.orders;
begin
  c_delivery   := case when p_customer->>'delivery' = 'retirada' then 'retirada' else 'entrega' end;
  pickup       := c_delivery = 'retirada';
  c_name       := _txt(p_customer->>'name', 'nome', 100, true, 3);
  c_phone      := regexp_replace(_txt(p_customer->>'phone', 'telefone', 20, true), '[^0-9+() -]', '', 'g');
  c_email      := _txt(p_customer->>'email', 'e-mail', 120);
  c_cep        := regexp_replace(_txt(p_customer->>'cep', 'CEP', 9, not pickup), '\D', '', 'g');
  c_street     := _txt(p_customer->>'street', 'rua', 150, not pickup);
  c_number     := _txt(p_customer->>'number', 'número', 20, not pickup);
  c_complement := _txt(p_customer->>'complement', 'complemento', 80);
  c_district   := _txt(p_customer->>'district', 'bairro', 80, not pickup);
  c_city       := _txt(p_customer->>'city', 'cidade', 80, not pickup);
  c_state      := upper(_txt(p_customer->>'state', 'estado', 2, not pickup));
  c_notes      := _txt(p_customer->>'notes', 'observações', 500);
  digits := regexp_replace(c_phone, '\D', '', 'g');
  if char_length(digits) < 10 then raise exception 'Telefone inválido (inclua o DDD)'; end if;
  if not pickup and char_length(c_cep) <> 8 then raise exception 'CEP inválido'; end if;
  if c_email <> '' and c_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then raise exception 'E-mail inválido'; end if;

  -- anti-abuso: limita pedidos por telefone e no total
  if (select count(*) from orders where created_at > now() - interval '1 hour'
        and regexp_replace(phone, '\D', '', 'g') = digits) >= 5 then
    raise exception 'Muitos pedidos seguidos. Fale com a loja pelo WhatsApp.';
  end if;
  if (select count(*) from orders where created_at > now() - interval '1 hour') >= 100 then
    raise exception 'Muitos pedidos no momento. Tente novamente em alguns minutos.';
  end if;

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 50 then
    raise exception 'Carrinho vazio ou inválido';
  end if;

  for rec in
    select (e->>'id')::bigint as id, sum((e->>'qty')::int) as qty
    from jsonb_array_elements(p_items) e group by 1 order by 1
  loop
    if rec.qty is null or rec.qty < 1 or rec.qty > 100 then raise exception 'Quantidade inválida'; end if;
    select * into p from products where id = rec.id and active for update;
    if not found then raise exception 'Um dos produtos não está mais disponível. Atualize o carrinho.'; end if;
    if p.stock < rec.qty then
      raise exception 'Estoque insuficiente para "%" (disponível: %).', p.name, p.stock;
    end if;
    update products set stock = stock - rec.qty where id = p.id;
    items := items || jsonb_build_object(
      'id', p.id, 'name', p.name, 'type', p.type, 'qty', rec.qty, 'price_cents', p.price_cents,
      'detail', concat_ws(' · ', nullif(p.set_name, ''), nullif(p.card_number, ''), nullif(p.condition, ''), nullif(p.language, '')));
    subtotal := subtotal + p.price_cents * rec.qty;
  end loop;

  -- retirada em mãos não tem frete; entrega é grátis em Jundiaí e Várzea Paulista
  free := pickup or (_norm(c_city) in ('jundiai', 'varzea paulista') and c_state = 'SP');

  loop
    b := uuid_send(gen_random_uuid());
    new_code := 'PK-';
    for i in 0..5 loop new_code := new_code || substr(alphabet, (get_byte(b, i) % 32) + 1, 1); end loop;
    exit when not exists (select 1 from orders where code = new_code);
  end loop;

  insert into orders (code, customer_name, phone, email, cep, street, number, complement, district, city, state, notes,
                      items, subtotal_cents, free_shipping, shipping_cents, delivery)
  values (new_code, c_name, c_phone, c_email, c_cep, c_street, c_number, c_complement, c_district, c_city, c_state, c_notes,
          items, subtotal, free, case when free then 0 end, c_delivery)
  returning * into o;
  return _public_order(o);
end $$;

-- a loja consulta esta função para saber se a opção de retirada já está disponível
create or replace function public.store_features() returns jsonb language sql stable as $$
  select jsonb_build_object('retirada', true);
$$;

revoke execute on function public._public_order(public.orders) from public, anon, authenticated;
grant execute on function public.place_order(jsonb, jsonb), public.store_features() to anon, authenticated;
