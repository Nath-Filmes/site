-- =====================================================================
-- NATH FILMES · PAINEL (leads, contratos, pagamentos, arquivos e gastos de campanha)
-- Registro do que foi aplicado no projeto "nath filmes site Project" em 02/12/2026.
-- Serve para recriar o banco, se precisar. Para rodar de novo: Supabase → SQL Editor → colar → Run.
--
-- Como funciona a segurança (leia antes de mexer):
--  - Só quem está na tabela painel_acesso (ou seja, o login que você criou) lê ou altera estas tabelas.
--    Visitantes do site continuam só ENVIANDO o formulário (leads_portfolio), sem ler nada.
--  - O formulário do site grava em leads_portfolio e um gatilho copia o contato para a tabela leads,
--    separando os UTM do endereço da página. Se o gatilho falhar, o formulário continua funcionando.
--  - Os contratos (PDF, foto) ficam num balde PRIVADO do Storage chamado "contratos".
-- =====================================================================

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- 1) Quem pode entrar no painel ----------------------------------------
create table public.painel_acesso (
  user_id   uuid primary key references auth.users(id) on delete cascade,
  criado_em timestamptz not null default now()
);
comment on table public.painel_acesso is 'Logins autorizados a abrir o painel. Sem linha aqui, o login nao enxerga nada.';
alter table public.painel_acesso enable row level security;
revoke all on public.painel_acesso from anon, authenticated;
grant select on public.painel_acesso to authenticated;
create policy "ver o proprio acesso" on public.painel_acesso
  for select to authenticated using (user_id = (select auth.uid()));

-- 2) Funcoes auxiliares (schema private: nao ficam expostas na API) -----
create or replace function private.tocar_atualizado_em() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.atualizado_em := now();
  return new;
end $$;

create or replace function private.param_url(url text, chave text) returns text
language sql immutable set search_path = '' as $$
  select nullif(btrim((regexp_match(coalesce(url, ''), '[?&]' || chave || '=([^&#]*)'))[1]), '')
$$;

-- 3) Leads ---------------------------------------------------------------
create table public.leads (
  id                uuid primary key default gen_random_uuid(),
  criado_em         timestamptz not null default now(),
  atualizado_em     timestamptz not null default now(),
  nome              text not null,
  celular           text,
  email             text,
  tipo              text not null default 'casamento',
  canal             text not null default 'whatsapp',
  fonte             text not null default 'outro',
  origem            text,
  utm_source        text,
  utm_medium        text,
  utm_campaign      text,
  utm_content       text,
  utm_term          text,
  ref               text,
  pagina            text,
  data_evento       date,
  etapa             text not null default 'novo',
  motivo_perda      text,
  observacoes       text,
  lead_portfolio_id uuid unique references public.leads_portfolio(id) on delete set null,
  constraint leads_nome_tamanho   check (char_length(btrim(nome)) between 2 and 120),
  constraint leads_celular_tam    check (celular is null or char_length(celular) <= 30),
  constraint leads_email_tam      check (email is null or char_length(email) <= 254),
  constraint leads_tipo           check (tipo in ('casamento', 'empresa', 'outro')),
  constraint leads_canal          check (canal in ('formulario', 'whatsapp', 'instagram', 'indicacao', 'outro')),
  constraint leads_fonte          check (fonte in ('google', 'meta', 'instagram', 'indicacao', 'site', 'outro')),
  constraint leads_etapa          check (etapa in ('novo', 'em_conversa', 'orcamento_enviado', 'fechado', 'perdido')),
  constraint leads_motivo         check (motivo_perda is null or motivo_perda in ('preco', 'data_indisponivel', 'escolheu_outro', 'sumiu', 'outro')),
  constraint leads_motivo_etapa   check (motivo_perda is null or etapa = 'perdido'),
  constraint leads_textos_tam     check (
    coalesce(char_length(origem), 0) <= 40 and coalesce(char_length(utm_source), 0) <= 150 and
    coalesce(char_length(utm_medium), 0) <= 150 and coalesce(char_length(utm_campaign), 0) <= 150 and
    coalesce(char_length(utm_content), 0) <= 150 and coalesce(char_length(utm_term), 0) <= 150 and
    coalesce(char_length(ref), 0) <= 60 and coalesce(char_length(pagina), 0) <= 500 and
    coalesce(char_length(observacoes), 0) <= 4000)
);
comment on table public.leads is 'Todos os contatos (formulario do site, WhatsApp, Instagram, indicacao) e o funil de cada um.';
create index leads_criado_em_idx on public.leads (criado_em desc);
create index leads_etapa_idx on public.leads (etapa);
create trigger leads_atualizado before update on public.leads
  for each row execute function private.tocar_atualizado_em();

-- 4) Contratos (um por lead fechado) ------------------------------------
create table public.contratos (
  id                  uuid primary key default gen_random_uuid(),
  lead_id             uuid not null unique references public.leads(id) on delete cascade,
  criado_em           timestamptz not null default now(),
  atualizado_em       timestamptz not null default now(),
  situacao            text not null default 'assinado',
  data_assinatura     date,
  data_evento         date not null,
  modalidade          text,
  pacote              text,
  cerimonia_local     text,
  cerimonia_endereco  text,
  cerimonia_horario   text,
  festa_local         text,
  festa_endereco      text,
  festa_horario       text,
  valor_total         numeric(10, 2),
  forma_pagamento     text,
  observacoes         text,
  briefing            text,
  constraint contratos_briefing_tam check (briefing is null or char_length(briefing) <= 30000),
  constraint contratos_situacao check (situacao in ('rascunho', 'enviado', 'assinado', 'cancelado')),
  constraint contratos_valor    check (valor_total is null or valor_total >= 0),
  constraint contratos_hora_c   check (cerimonia_horario is null or cerimonia_horario ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  constraint contratos_hora_f   check (festa_horario is null or festa_horario ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  constraint contratos_textos   check (
    coalesce(char_length(modalidade), 0) <= 60 and coalesce(char_length(pacote), 0) <= 60 and
    coalesce(char_length(cerimonia_local), 0) <= 200 and coalesce(char_length(cerimonia_endereco), 0) <= 300 and
    coalesce(char_length(festa_local), 0) <= 200 and coalesce(char_length(festa_endereco), 0) <= 300 and
    coalesce(char_length(forma_pagamento), 0) <= 300 and coalesce(char_length(observacoes), 0) <= 4000)
);
comment on table public.contratos is 'Dados do contrato e do evento de cada casal que fechou.';
create trigger contratos_atualizado before update on public.contratos
  for each row execute function private.tocar_atualizado_em();

-- 5) Pagamentos (entrada e parcelas) ------------------------------------
create table public.pagamentos (
  id          uuid primary key default gen_random_uuid(),
  contrato_id uuid not null references public.contratos(id) on delete cascade,
  criado_em   timestamptz not null default now(),
  descricao   text not null,
  valor       numeric(10, 2) not null,
  vencimento  date not null,
  pago_em     date,
  constraint pagamentos_descricao check (char_length(btrim(descricao)) between 1 and 80),
  constraint pagamentos_valor     check (valor >= 0)
);
create index pagamentos_contrato_idx on public.pagamentos (contrato_id);
create index pagamentos_abertos_idx on public.pagamentos (vencimento) where pago_em is null;

-- 6) Arquivos do contrato (o arquivo em si fica no Storage) --------------
create table public.arquivos (
  id          uuid primary key default gen_random_uuid(),
  contrato_id uuid not null references public.contratos(id) on delete cascade,
  criado_em   timestamptz not null default now(),
  nome        text not null,
  caminho     text not null unique,
  constraint arquivos_nome    check (char_length(btrim(nome)) between 1 and 200),
  constraint arquivos_caminho check (char_length(caminho) <= 500)
);
create index arquivos_contrato_idx on public.arquivos (contrato_id);

-- 7) Gastos das campanhas (hoje digitados no painel; depois podem vir do Google e do Meta) ----
create table public.gastos_campanha (
  id             uuid primary key default gen_random_uuid(),
  criado_em      timestamptz not null default now(),
  plataforma     text not null,
  periodo_inicio date not null,
  periodo_fim    date not null,
  campanha       text,
  gasto          numeric(10, 2) not null,
  cliques        integer,
  impressoes     integer,
  fonte          text not null default 'manual',
  constraint gastos_plataforma check (plataforma in ('google', 'meta')),
  constraint gastos_periodo    check (periodo_fim >= periodo_inicio),
  constraint gastos_valores    check (gasto >= 0 and (cliques is null or cliques >= 0) and (impressoes is null or impressoes >= 0)),
  constraint gastos_campanha_t check (campanha is null or char_length(campanha) <= 120),
  constraint gastos_fonte      check (fonte in ('manual', 'api'))
);
create index gastos_periodo_idx on public.gastos_campanha (periodo_inicio);

-- 8) Seguranca: so o login autorizado enxerga e altera ------------------
do $$
declare
  t text;
begin
  foreach t in array array['leads', 'contratos', 'pagamentos', 'arquivos', 'gastos_campanha'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format(
      'create policy "so o painel" on public.%I for all to authenticated
         using (exists (select 1 from public.painel_acesso a where a.user_id = (select auth.uid())))
         with check (exists (select 1 from public.painel_acesso a where a.user_id = (select auth.uid())))', t);
  end loop;
end $$;

-- 9) O formulario do site (leads_portfolio) passa a alimentar a tabela leads ----
create or replace function private.copiar_lead_do_site() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  u_src text := left(private.param_url(new.pagina, 'utm_source'), 150);
  gcl   text := private.param_url(new.pagina, 'gclid');
  fbc   text := private.param_url(new.pagina, 'fbclid');
  fnt   text;
begin
  fnt := case
    when lower(coalesce(u_src, '')) in ('google', 'googleads', 'google_ads', 'adwords', 'g') or gcl is not null then 'google'
    when lower(coalesce(u_src, '')) in ('meta', 'facebook', 'fb', 'instagram', 'ig') or fbc is not null then 'meta'
    when u_src is not null then 'outro'
    else 'site' end;
  insert into public.leads (nome, celular, email, canal, fonte, origem, utm_source, utm_medium, utm_campaign,
                            utm_content, utm_term, pagina, lead_portfolio_id, criado_em)
  values (new.nome, new.celular, new.email, 'formulario', fnt, new.origem, u_src,
          left(private.param_url(new.pagina, 'utm_medium'), 150),
          left(private.param_url(new.pagina, 'utm_campaign'), 150),
          left(private.param_url(new.pagina, 'utm_content'), 150),
          left(private.param_url(new.pagina, 'utm_term'), 150),
          new.pagina, new.id, new.created_at)
  on conflict (lead_portfolio_id) do nothing;
  return new;
exception when others then
  -- o formulario do site nunca pode falhar por causa do painel
  raise warning 'copiar_lead_do_site falhou: %', sqlerrm;
  return new;
end $$;
revoke all on function private.copiar_lead_do_site() from public, anon, authenticated;
create trigger leads_portfolio_copia after insert on public.leads_portfolio
  for each row execute function private.copiar_lead_do_site();

-- contatos que ja existiam antes do painel
insert into public.leads (nome, celular, email, canal, fonte, origem, pagina, lead_portfolio_id, criado_em)
select nome, celular, email, 'formulario', 'site', origem, pagina, id, created_at
from public.leads_portfolio
on conflict (lead_portfolio_id) do nothing;

-- 10) Storage: balde privado para os contratos --------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('contratos', 'contratos', false, 20971520,
        array['application/pdf', 'image/jpeg', 'image/png', 'application/msword',
              'application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
on conflict (id) do nothing;

create policy "painel le contratos" on storage.objects for select to authenticated
  using (bucket_id = 'contratos' and exists (select 1 from public.painel_acesso a where a.user_id = (select auth.uid())));
create policy "painel envia contratos" on storage.objects for insert to authenticated
  with check (bucket_id = 'contratos' and exists (select 1 from public.painel_acesso a where a.user_id = (select auth.uid())));
create policy "painel troca contratos" on storage.objects for update to authenticated
  using (bucket_id = 'contratos' and exists (select 1 from public.painel_acesso a where a.user_id = (select auth.uid())))
  with check (bucket_id = 'contratos' and exists (select 1 from public.painel_acesso a where a.user_id = (select auth.uid())));
create policy "painel apaga contratos" on storage.objects for delete to authenticated
  using (bucket_id = 'contratos' and exists (select 1 from public.painel_acesso a where a.user_id = (select auth.uid())));
