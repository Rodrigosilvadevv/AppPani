-- =====================================================================
-- 0003 — RETIRADA NA LOJA
-- O cliente escolhe, no fechamento da sacola, entre receber em casa (delivery)
-- ou buscar na panificadora (retirada). Retirada: sem taxa de entrega, sem
-- endereço, e o caminho do pedido é recebido → preparando → pronto → retirado.
-- O pedido continua com tipo = 'delivery' (aparece na mesma aba da pani);
-- a coluna "retirada" diz se é para buscar.
-- =====================================================================

alter table public.pedidos add column if not exists retirada boolean not null default false;

alter table public.pedidos drop constraint if exists pedidos_mesa_ou_endereco_check;
alter table public.pedidos add constraint pedidos_mesa_ou_endereco_check
  check ((tipo = 'mesa' and coalesce(mesa, '') <> '')
      or (tipo = 'delivery' and (retirada or coalesce(endereco, '') <> '')));

-- a assinatura muda (novo parâmetro p_retirada): remove a antiga para não haver duas versões
drop function if exists public.fazer_pedido(uuid, text, jsonb, text, text, text, text, text, text, numeric);

create or replace function public.fazer_pedido(
  p_pani      uuid,
  p_tipo      text,
  p_itens     jsonb,
  p_mesa      text    default null,
  p_cliente   text    default '',
  p_obs       text    default '',
  p_telefone  text    default null,
  p_endereco  text    default null,
  p_pagamento text    default null,
  p_troco     numeric default null,
  p_retirada  boolean default false
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid   uuid := auth.uid();
  v_pani  public.panis%rowtype;
  v_menu  public.cardapio_itens%rowtype;
  v_item  jsonb;
  v_un    text;
  v_qtd   numeric;
  v_linha numeric;
  v_sub   numeric := 0;
  v_taxa  numeric := 0;
  v_lin   jsonb := '[]'::jsonb;
  v_id    uuid;
  v_fone  text := regexp_replace(coalesce(p_telefone, ''), '\D', '', 'g');
  v_end   text := left(trim(coalesce(p_endereco, '')), 300);
  v_ret   boolean := coalesce(p_retirada, false) and p_tipo = 'delivery';
begin
  select * into v_pani from public.panis where id = p_pani;
  if not found then raise exception 'Panificadora não encontrada.'; end if;
  if p_tipo is null or p_tipo not in ('mesa', 'delivery') then raise exception 'Tipo de pedido inválido.'; end if;
  if p_itens is null or jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) = 0 then
    raise exception 'Seu pedido está vazio.';
  end if;
  if jsonb_array_length(p_itens) > 60 then raise exception 'Itens demais em um pedido só.'; end if;

  if p_tipo = 'mesa' then
    if coalesce(trim(p_mesa), '') = '' then raise exception 'Informe o número da mesa.'; end if;
    -- freio contra robô: no máximo 8 pedidos por mesa em 5 minutos
    if (select count(*) from public.pedidos
         where pani_id = p_pani and mesa = trim(p_mesa) and created_at > now() - interval '5 minutes') >= 8 then
      raise exception 'Muitos pedidos seguidos nesta mesa. Chame o atendente.';
    end if;
  else
    if v_uid is null then raise exception 'Entre na sua conta para pedir delivery.'; end if;
    if not v_pani.delivery or not v_pani.visivel then raise exception 'Esta panificadora não está recebendo delivery agora.'; end if;
    if not v_ret and v_end = '' then raise exception 'Informe o endereço de entrega.'; end if;
    if length(v_fone) < 10 or length(v_fone) > 13 then raise exception 'Informe um telefone com DDD.'; end if;
    if p_pagamento is null or p_pagamento not in ('pix', 'dinheiro', 'cartao') then raise exception 'Escolha a forma de pagamento.'; end if;
    if (select count(*) from public.pedidos
         where user_id = v_uid and status in ('novo', 'preparando', 'pronto', 'saiu')) >= 5 then
      raise exception 'Você já tem 5 pedidos em andamento. Aguarde a entrega de algum.';
    end if;
    v_taxa := case when v_ret then 0 else coalesce(v_pani.taxa_entrega, 0) end;
  end if;

  for v_item in select value from jsonb_array_elements(p_itens) loop
    begin
      select * into v_menu from public.cardapio_itens
       where id = (v_item->>'id')::uuid and pani_id = p_pani and ativo;
    exception when invalid_text_representation then
      raise exception 'Item inválido no pedido.';
    end;
    if not found or v_menu.preco is null then
      raise exception 'Um item do seu pedido não está mais disponível. Atualize a página.';
    end if;

    if p_tipo = 'mesa' and v_menu.tipo not in ('chapa', 'bebida') then
      raise exception '"%" não pode ser pedido pela mesa.', v_menu.nome;
    end if;
    if p_tipo = 'delivery' and (v_menu.tipo <> 'balcao' or v_menu.cat is null or v_menu.unidade is null) then
      raise exception '"%" não está disponível no delivery.', v_menu.nome;
    end if;

    v_un := coalesce(v_menu.unidade, 'un');
    begin
      v_qtd := (v_item->>'qtd')::numeric;
    exception when others then
      raise exception 'Quantidade inválida.';
    end;

    if v_un = 'kg' then
      -- quantidade em gramas: de 50 g a 10 kg
      if v_qtd is null or v_qtd < 50 or v_qtd > 10000 then raise exception 'Quantidade de "%" inválida (50 g a 10 kg).', v_menu.nome; end if;
      v_qtd := round(v_qtd);
      v_linha := round(v_menu.preco * v_qtd / 1000, 2);
    else
      if v_qtd is null or v_qtd < 1 or v_qtd > 99 or v_qtd <> trunc(v_qtd) then raise exception 'Quantidade de "%" inválida.', v_menu.nome; end if;
      v_linha := round(v_menu.preco * v_qtd, 2);
    end if;

    v_sub := v_sub + v_linha;
    v_lin := v_lin || jsonb_build_array(jsonb_build_object(
      'id', v_menu.id, 'nome', v_menu.nome, 'unidade', v_un,
      'qtd', v_qtd, 'preco', v_menu.preco, 'total', v_linha));
  end loop;

  if p_tipo = 'delivery' and v_sub < coalesce(v_pani.pedido_minimo, 0) then
    raise exception 'O pedido mínimo desta panificadora é R$ %.', replace(to_char(v_pani.pedido_minimo, 'FM999990.00'), '.', ',');
  end if;
  if p_tipo = 'delivery' and p_pagamento = 'dinheiro' and p_troco is not null and p_troco > 0 and p_troco < v_sub + v_taxa then
    raise exception 'O troco precisa ser para um valor maior que o total.';
  end if;

  insert into public.pedidos (
    pani_id, tipo, user_id, mesa, cliente, obs, itens, subtotal, taxa_entrega, total,
    telefone, endereco, pagamento, troco, status, retirada
  ) values (
    p_pani, p_tipo, v_uid,
    case when p_tipo = 'mesa' then left(trim(p_mesa), 20) end,
    left(trim(coalesce(p_cliente, '')), 60),
    left(trim(coalesce(p_obs, '')), 300),
    v_lin, v_sub, v_taxa, v_sub + v_taxa,
    case when p_tipo = 'delivery' then v_fone end,
    case when p_tipo = 'delivery' and not v_ret then v_end end,
    case when p_tipo = 'delivery' then p_pagamento end,
    case when p_tipo = 'delivery' and p_pagamento = 'dinheiro' and p_troco > 0 then round(p_troco, 2) end,
    'novo', v_ret
  ) returning id into v_id;

  -- lembra o endereço para o próximo pedido
  if p_tipo = 'delivery' and not v_ret then
    insert into public.dados_entrega (user_id, endereco, telefone, updated_at)
    values (v_uid, v_end, v_fone, now())
    on conflict (user_id) do update set endereco = excluded.endereco, telefone = excluded.telefone, updated_at = now();
  end if;

  return jsonb_build_object('id', v_id, 'total', v_sub + v_taxa);
end;
$$;

grant execute on function public.fazer_pedido(uuid, text, jsonb, text, text, text, text, text, text, numeric, boolean) to anon, authenticated;

-- acompanhamento: informa se é retirada e o endereço da loja (para o cliente ir buscar)
create or replace function public.acompanhar_pedido(p_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', o.id, 'tipo', o.tipo, 'retirada', o.retirada, 'status', o.status, 'mesa', o.mesa, 'cliente', o.cliente,
    'itens', o.itens, 'subtotal', coalesce(o.subtotal, o.total), 'taxa_entrega', o.taxa_entrega, 'total', o.total,
    'obs', o.obs, 'pagamento', o.pagamento, 'troco', o.troco,
    'created_at', o.created_at, 'updated_at', o.updated_at,
    'meu', (o.user_id is not null and o.user_id = auth.uid()),
    'endereco', case when o.user_id = auth.uid() or p.owner = auth.uid() then o.endereco end,
    'pani', jsonb_build_object('id', p.id, 'nome', p.nome, 'slug', p.slug, 'emoji', p.emoji,
                               'foto_url', p.foto_url, 'whatsapp', p.whatsapp, 'tempo_entrega', p.tempo_entrega,
                               'endereco', p.endereco)
  )
  from public.pedidos o join public.panis p on p.id = o.pani_id
  where o.id = p_id;
$$;
