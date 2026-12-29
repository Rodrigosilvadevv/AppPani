alter table public.pedidos add column if not exists retirada boolean not null default false;
alter table public.pedidos add column if not exists encomenda boolean not null default false;
alter table public.pedidos add column if not exists para_quando timestamptz;
alter table public.pedidos add column if not exists pronto_em timestamptz;

alter table public.pedidos drop constraint if exists pedidos_mesa_ou_endereco_check;
alter table public.pedidos add constraint pedidos_mesa_ou_endereco_check
  check ((tipo = 'mesa' and coalesce(mesa, '') <> '')
      or (tipo = 'delivery' and (retirada or coalesce(endereco, '') <> '')));

create index if not exists pedidos_encomendas_idx on public.pedidos (pani_id, para_quando) where encomenda;

alter table public.panis add column if not exists entrega boolean not null default true;
alter table public.panis add column if not exists encomendas boolean not null default false;
alter table public.panis add column if not exists codigo_equipe text;
update public.panis set codigo_equipe = upper(substr(md5(random()::text || id::text), 1, 6)) where codigo_equipe is null;
alter table public.panis alter column codigo_equipe set default upper(substr(md5(random()::text), 1, 6));
create unique index if not exists panis_codigo_equipe_idx on public.panis (codigo_equipe);

alter table public.cardapio_itens add column if not exists esgotado boolean not null default false;
alter table public.cardapio_itens add column if not exists estoque integer;
alter table public.cardapio_itens add column if not exists enviado_por uuid references auth.users(id) on delete set null;
alter table public.cardapio_itens drop constraint if exists cardapio_estoque_check;
alter table public.cardapio_itens add constraint cardapio_estoque_check check (estoque is null or estoque between 0 and 9999);

create table if not exists public.equipe (
  id uuid primary key default gen_random_uuid(),
  pani_id uuid not null references public.panis(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  nome text not null default '',
  papel text not null default 'producao' check (papel in ('balcao', 'producao')),
  aprovado boolean not null default false,
  created_at timestamptz not null default now(),
  unique (pani_id, user_id)
);
alter table public.equipe enable row level security;

create table if not exists public.pedido_msgs (
  id uuid primary key default gen_random_uuid(),
  pedido_id uuid not null references public.pedidos(id) on delete cascade,
  de text not null check (de in ('pani', 'cliente')),
  autor uuid references auth.users(id) on delete set null,
  txt text not null check (length(trim(txt)) between 1 and 300),
  created_at timestamptz not null default now()
);
create index if not exists pedido_msgs_pedido_idx on public.pedido_msgs (pedido_id, created_at);
alter table public.pedido_msgs enable row level security;

create table if not exists public.config_interna (chave text primary key, valor text not null);
alter table public.config_interna enable row level security;
revoke all on public.config_interna from anon, authenticated;
insert into public.config_interna (chave, valor)
values ('segredo_cron', encode(sha256((random()::text || clock_timestamp()::text || random()::text)::bytea), 'hex'))
on conflict (chave) do nothing;

create or replace function public.ehequipe(p uuid, p_papel text default null)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.equipe e
    where e.pani_id = p and e.user_id = auth.uid() and e.aprovado
      and (p_papel is null or e.papel = p_papel)
  );
$$;

create or replace function public.ehdapani(p uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.ehdono(p) or public.ehequipe(p);
$$;

drop policy if exists equipe_ve on public.equipe;
create policy equipe_ve on public.equipe for select to authenticated
  using (user_id = auth.uid() or public.ehdono(pani_id) or public.ehequipe(pani_id));
drop policy if exists equipe_dono_edita on public.equipe;
create policy equipe_dono_edita on public.equipe for update to authenticated
  using (public.ehdono(pani_id)) with check (public.ehdono(pani_id));
drop policy if exists equipe_sai on public.equipe;
create policy equipe_sai on public.equipe for delete to authenticated
  using (user_id = auth.uid() or public.ehdono(pani_id));

create or replace function public.protege_equipe()
returns trigger language plpgsql as $$
begin
  new.pani_id := old.pani_id;
  new.user_id := old.user_id;
  new.created_at := old.created_at;
  return new;
end;
$$;
drop trigger if exists protege_equipe on public.equipe;
create trigger protege_equipe before update on public.equipe for each row execute function public.protege_equipe();

create or replace function public.entrar_equipe(p_codigo text, p_papel text default 'producao')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_pani public.panis%rowtype;
  v_nome text;
begin
  if v_uid is null then raise exception 'Entre na sua conta primeiro.'; end if;
  if p_papel not in ('balcao', 'producao') then raise exception 'Escolha balcão ou produção.'; end if;
  select * into v_pani from public.panis where codigo_equipe = upper(trim(coalesce(p_codigo, '')));
  if not found then raise exception 'Código não encontrado. Confira com a panificadora.'; end if;
  if v_pani.owner = v_uid then raise exception 'Você é o dono desta panificadora.'; end if;
  if (select count(*) from public.equipe where pani_id = v_pani.id) >= 30 then
    raise exception 'Esta panificadora já tem gente demais na equipe.';
  end if;
  select nome into v_nome from public.profiles where id = v_uid;
  insert into public.equipe (pani_id, user_id, nome, papel)
  values (v_pani.id, v_uid, left(coalesce(v_nome, ''), 60), p_papel)
  on conflict (pani_id, user_id) do update set papel = excluded.papel;
  return jsonb_build_object('pani_id', v_pani.id, 'nome', v_pani.nome);
end;
$$;
revoke all on function public.entrar_equipe(text, text) from public, anon;
grant execute on function public.entrar_equipe(text, text) to authenticated;

drop policy if exists pedidos_equipe_ve on public.pedidos;
create policy pedidos_equipe_ve on public.pedidos for select to authenticated
  using (public.ehequipe(pani_id));
drop policy if exists pedidos_equipe_muda on public.pedidos;
create policy pedidos_equipe_muda on public.pedidos for update to authenticated
  using (public.ehequipe(pani_id)) with check (public.ehequipe(pani_id));

drop policy if exists cardapio_equipe_cria on public.cardapio_itens;
create policy cardapio_equipe_cria on public.cardapio_itens for insert to authenticated
  with check (public.ehequipe(pani_id) and enviado_por = auth.uid());
drop policy if exists cardapio_equipe_muda on public.cardapio_itens;
create policy cardapio_equipe_muda on public.cardapio_itens for update to authenticated
  using (public.ehequipe(pani_id)) with check (public.ehequipe(pani_id));

create or replace function public.protege_item_equipe()
returns trigger language plpgsql as $$
begin
  if public.ehdono(coalesce(new.pani_id, old.pani_id)) or public.ehadm() then return new; end if;
  if tg_op = 'UPDATE' then
    new.pani_id := old.pani_id;
    if public.ehequipe(old.pani_id, 'producao') and not public.ehequipe(old.pani_id, 'balcao') then
      new.preco := old.preco;
      new.ativo := old.ativo;
    end if;
  else
    if public.ehequipe(new.pani_id, 'producao') then new.preco := null; end if;
  end if;
  return new;
end;
$$;
drop trigger if exists protege_item_equipe on public.cardapio_itens;
create trigger protege_item_equipe before insert or update on public.cardapio_itens
  for each row execute function public.protege_item_equipe();

drop policy if exists msgs_ve on public.pedido_msgs;
create policy msgs_ve on public.pedido_msgs for select to authenticated
  using (exists (select 1 from public.pedidos o where o.id = pedido_id
                 and (o.user_id = auth.uid() or public.ehdapani(o.pani_id))));
drop policy if exists msgs_envia on public.pedido_msgs;
create policy msgs_envia on public.pedido_msgs for insert to authenticated
  with check (autor = auth.uid() and exists (
    select 1 from public.pedidos o where o.id = pedido_id
      and ((de = 'pani' and public.ehdapani(o.pani_id))
        or (de = 'cliente' and o.user_id = auth.uid()))));

drop function if exists public.fazer_pedido(uuid, text, jsonb, text, text, text, text, text, text, numeric);
drop function if exists public.fazer_pedido(uuid, text, jsonb, text, text, text, text, text, text, numeric, boolean);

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
  p_retirada  boolean default false,
  p_encomenda boolean default false,
  p_para      timestamptz default null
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
  v_nome  text := left(trim(coalesce(p_cliente, '')), 60);
  v_ret   boolean := coalesce(p_retirada, false) and p_tipo = 'delivery';
  v_enc   boolean := coalesce(p_encomenda, false) and p_tipo = 'delivery';
  v_hoje  date := (now() at time zone 'America/Sao_Paulo')::date;
  v_dia   date;
  v_peso  numeric := 0;
  v_min   int;
  v_hora  int := extract(hour from (now() at time zone 'America/Sao_Paulo'))::int;
  v_pronto timestamptz;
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
    if (select count(*) from public.pedidos
         where pani_id = p_pani and mesa = trim(p_mesa) and created_at > now() - interval '5 minutes') >= 8 then
      raise exception 'Muitos pedidos seguidos nesta mesa. Chame o atendente.';
    end if;
  else
    if not v_pani.delivery or not v_pani.visivel then raise exception 'Esta panificadora não está recebendo pedidos pelo app agora.'; end if;
    if not v_ret and not v_pani.entrega then raise exception 'Esta panificadora não está fazendo entrega agora. Escolha retirar na loja.'; end if;
    if v_enc then
      if not v_pani.encomendas then raise exception 'Esta panificadora não está aceitando encomendas.'; end if;
      if p_para is null then raise exception 'Escolha o dia e a hora da encomenda.'; end if;
      v_dia := (p_para at time zone 'America/Sao_Paulo')::date;
      if v_dia < v_hoje + 1 or v_dia > v_hoje + 2 then
        raise exception 'Encomenda só para amanhã ou depois de amanhã.';
      end if;
    end if;
    if not v_ret and v_end = '' then raise exception 'Informe o endereço de entrega.'; end if;
    if length(v_fone) < 10 or length(v_fone) > 13 then raise exception 'Informe um telefone com DDD.'; end if;
    if p_pagamento is null or p_pagamento not in ('pix', 'dinheiro', 'cartao') then raise exception 'Escolha a forma de pagamento.'; end if;

    if v_uid is not null then
      if (select count(*) from public.pedidos
           where user_id = v_uid and status in ('novo', 'preparando', 'pronto', 'saiu')) >= 5 then
        raise exception 'Você já tem 5 pedidos em andamento. Aguarde a entrega de algum.';
      end if;
    else
      if length(v_nome) < 2 then raise exception 'Informe seu nome.'; end if;
      if (select count(*) from public.pedidos
           where pani_id = p_pani and telefone = v_fone and status in ('novo', 'preparando', 'pronto', 'saiu')) >= 3 then
        raise exception 'Este telefone já tem 3 pedidos em andamento aqui. Aguarde a entrega ou fale com a padaria.';
      end if;
      if (select count(*) from public.pedidos
           where pani_id = p_pani and tipo = 'delivery' and user_id is null
             and created_at > now() - interval '10 minutes') >= 30 then
        raise exception 'Muitos pedidos ao mesmo tempo. Tente de novo em alguns minutos.';
      end if;
    end if;
    v_taxa := case when v_ret then 0 else coalesce(v_pani.taxa_entrega, 0) end;
  end if;

  for v_item in select value from jsonb_array_elements(p_itens) loop
    begin
      select * into v_menu from public.cardapio_itens
       where id = (v_item->>'id')::uuid and pani_id = p_pani and ativo
       for update;
    exception when invalid_text_representation then
      raise exception 'Item inválido no pedido.';
    end;
    if not found or v_menu.preco is null then
      raise exception 'Um item do seu pedido não está mais disponível. Atualize a página.';
    end if;
    if v_menu.esgotado and not v_enc then
      raise exception '"%" esgotou. Tire da sacola ou faça uma encomenda.', v_menu.nome;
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
      if v_qtd is null or v_qtd < 50 or v_qtd > 10000 then raise exception 'Quantidade de "%" inválida (50 g a 10 kg).', v_menu.nome; end if;
      v_qtd := round(v_qtd);
      v_linha := round(v_menu.preco * v_qtd / 1000, 2);
      v_peso := v_peso + v_qtd / 500;
    else
      if v_qtd is null or v_qtd < 1 or v_qtd > 99 or v_qtd <> trunc(v_qtd) then raise exception 'Quantidade de "%" inválida.', v_menu.nome; end if;
      v_linha := round(v_menu.preco * v_qtd, 2);
      v_peso := v_peso + v_qtd;
      if not v_enc and v_menu.estoque is not null then
        if v_qtd > v_menu.estoque then
          raise exception 'Só restam % de "%".', v_menu.estoque, v_menu.nome;
        end if;
        update public.cardapio_itens
           set estoque = estoque - v_qtd::int,
               esgotado = (estoque - v_qtd::int) <= 0
         where id = v_menu.id;
      end if;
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

  if v_enc then
    v_pronto := p_para;
  elsif p_tipo = 'delivery' then
    v_min := 10 + least(ceil(v_peso / 4)::int * 2, 40);
    if v_hora between 6 and 7 then v_min := v_min + 10; end if;
    v_pronto := now() + make_interval(mins => v_min);
  end if;

  insert into public.pedidos (
    pani_id, tipo, user_id, mesa, cliente, obs, itens, subtotal, taxa_entrega, total,
    telefone, endereco, pagamento, troco, status, retirada, encomenda, para_quando, pronto_em
  ) values (
    p_pani, p_tipo, v_uid,
    case when p_tipo = 'mesa' then left(trim(p_mesa), 20) end,
    v_nome,
    left(trim(coalesce(p_obs, '')), 300),
    v_lin, v_sub, v_taxa, v_sub + v_taxa,
    case when p_tipo = 'delivery' then v_fone end,
    case when p_tipo = 'delivery' and not v_ret then v_end end,
    case when p_tipo = 'delivery' then p_pagamento end,
    case when p_tipo = 'delivery' and p_pagamento = 'dinheiro' and p_troco > 0 then round(p_troco, 2) end,
    'novo', v_ret, v_enc,
    case when v_enc then p_para end,
    v_pronto
  ) returning id into v_id;

  if p_tipo = 'delivery' and not v_ret and v_uid is not null then
    insert into public.dados_entrega (user_id, endereco, telefone, updated_at)
    values (v_uid, v_end, v_fone, now())
    on conflict (user_id) do update set endereco = excluded.endereco, telefone = excluded.telefone, updated_at = now();
  end if;

  return jsonb_build_object('id', v_id, 'total', v_sub + v_taxa, 'pronto_em', v_pronto);
end;
$$;
grant execute on function public.fazer_pedido(uuid, text, jsonb, text, text, text, text, text, text, numeric, boolean, boolean, timestamptz) to anon, authenticated;

create or replace function public.acompanhar_pedido(p_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', o.id, 'tipo', o.tipo, 'retirada', o.retirada, 'encomenda', o.encomenda,
    'para_quando', o.para_quando, 'pronto_em', o.pronto_em,
    'status', o.status, 'mesa', o.mesa, 'cliente', o.cliente,
    'itens', o.itens, 'subtotal', coalesce(o.subtotal, o.total), 'taxa_entrega', o.taxa_entrega, 'total', o.total,
    'obs', o.obs, 'pagamento', o.pagamento, 'troco', o.troco,
    'created_at', o.created_at, 'updated_at', o.updated_at,
    'meu', (o.user_id is not null and o.user_id = auth.uid()),
    'endereco', case when o.user_id = auth.uid() or public.ehdapani(o.pani_id) then o.endereco end,
    'pani', jsonb_build_object('id', p.id, 'nome', p.nome, 'slug', p.slug, 'emoji', p.emoji,
                               'foto_url', p.foto_url, 'whatsapp', p.whatsapp, 'tempo_entrega', p.tempo_entrega,
                               'endereco', p.endereco)
  )
  from public.pedidos o join public.panis p on p.id = o.pani_id
  where o.id = p_id;
$$;

create or replace function public.minha_equipe()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', e.id, 'pani_id', e.pani_id, 'papel', e.papel, 'aprovado', e.aprovado,
    'pani', jsonb_build_object('id', p.id, 'nome', p.nome, 'foto_url', p.foto_url, 'emoji', p.emoji)
  ) order by e.created_at), '[]'::jsonb)
  from public.equipe e join public.panis p on p.id = e.pani_id
  where e.user_id = auth.uid();
$$;
grant execute on function public.minha_equipe() to authenticated;
