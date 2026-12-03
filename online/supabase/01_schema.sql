-- ============================================================================
-- CineLab · versão online (Supabase / PostgreSQL)
-- Tema 1 (relacional) em tabelas reais; Tema 3 (sessões e progresso) e
-- Tema 5 (telemetria) portados para o PostgreSQL só para a versão online.
-- O navegador NÃO acessa as tabelas: tudo passa por funções (RPC) abaixo.
-- ============================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- Tema 1
create table if not exists t1_planos (
    plano_id   smallint    primary key,
    nome       varchar(50) not null unique,
    telas      smallint    not null check (telas > 0),
    qualidade  varchar(20) not null,
    anuncios   boolean     not null,
    plan_tier  varchar(10) not null unique  -- usado pela telemetria (Tema 5)
);

create table if not exists t1_historico_precos (
    plano_id        smallint      not null references t1_planos(plano_id),
    vigencia_inicio date          not null,
    vigencia_fim    date,
    preco           numeric(10,2) not null check (preco > 0),
    primary key (plano_id, vigencia_inicio)
);

create table if not exists t1_contas (
    conta_id          int          primary key,
    nome              varchar(100) not null,
    email             varchar(150) not null unique,
    uf                char(2)      not null,
    plano_id          smallint     not null references t1_planos(plano_id),
    data_cadastro     date         not null,
    data_cancelamento date,
    check (data_cancelamento is null or data_cancelamento >= data_cadastro)
);
create sequence if not exists t1_contas_online_seq start 1000001;

create table if not exists t1_faturas (
    fatura_id       bigserial     primary key,
    conta_id        int           not null references t1_contas(conta_id),
    plano_id        smallint      not null references t1_planos(plano_id),
    competencia     date          not null,
    data_vencimento date          not null,
    valor           numeric(10,2) not null check (valor >= 0),
    forma_pagamento varchar(20)   not null
        check (forma_pagamento in ('cartao_credito','pix','boleto','cartao_debito')),
    status          varchar(10)   not null check (status in ('paga','pendente','falhou')),
    data_pagamento  date,
    unique (conta_id, competencia)
);
create index if not exists idx_t1_faturas_competencia on t1_faturas (competencia);
create index if not exists idx_t1_faturas_status      on t1_faturas (status);

-- ---------------------------------------------------------------- Tema 3 (porte do Redis)
create table if not exists t3_usuarios (
    user_id    bigint generated always as identity primary key,
    nome       varchar(100) not null,
    email      varchar(150) not null unique,
    senha_hash text         not null,
    conta_id   int          not null references t1_contas(conta_id),
    criado_em  timestamptz  not null default now()
);

-- session:{id}  /  access:{token}  /  refresh:{token}
create table if not exists t3_sessoes (
    session_id uuid        primary key default gen_random_uuid(),
    user_id    bigint      not null references t3_usuarios(user_id) on delete cascade,
    criada_em  timestamptz not null default now(),
    expira_em  timestamptz not null
);
create table if not exists t3_tokens (
    token      text        primary key,
    session_id uuid        not null references t3_sessoes(session_id) on delete cascade,
    tipo       varchar(10) not null check (tipo in ('access','refresh')),
    expira_em  timestamptz not null
);

-- progress:{user}:{content}  +  continue:{user} (ordenado por último acesso)
create table if not exists t3_progresso (
    user_id       bigint      not null references t3_usuarios(user_id) on delete cascade,
    content_id    varchar(120) not null,
    posicao       int         not null check (posicao >= 0),
    ultimo_acesso timestamptz not null default now(),
    primary key (user_id, content_id)
);

-- ---------------------------------------------------------------- Tema 5 (telemetria)
create table if not exists t5_telemetria (
    id              bigint generated always as identity primary key,
    ts              timestamptz not null default now(),
    session_id      uuid        not null,
    user_id         bigint      not null,
    media_id        varchar(120) not null,
    plan_tier       varchar(10) not null,
    device          varchar(20),
    network         varchar(20),
    cdn_node        varchar(30),
    bitrate_kbps    int,
    buffer_health_s real,
    rebuffer_ms     int,
    dropped_frames  int,
    latency_ms      int,
    resolution      varchar(10),
    status          varchar(12)
);
create index if not exists idx_t5_ts on t5_telemetria (ts desc);

-- Ninguém acessa as tabelas direto pela API: só pelas funções
alter table t1_planos           enable row level security;
alter table t1_historico_precos enable row level security;
alter table t1_contas           enable row level security;
alter table t1_faturas          enable row level security;
alter table t3_usuarios         enable row level security;
alter table t3_sessoes          enable row level security;
alter table t3_tokens           enable row level security;
alter table t3_progresso        enable row level security;
alter table t5_telemetria       enable row level security;

-- ============================================================================
-- Funções auxiliares (internas)
-- ============================================================================
create or replace function t1_preco(p_plano int, p_data date) returns numeric
language sql stable set search_path = public, extensions as $$
  select preco from t1_historico_precos
  where plano_id = p_plano and vigencia_inicio <= p_data
    and (vigencia_fim is null or vigencia_fim >= p_data)
  order by vigencia_inicio desc limit 1
$$;

create or replace function t3_sessao(p_token text) returns table(session_id uuid, user_id bigint)
language sql stable security definer set search_path = public, extensions as $$
  select s.session_id, s.user_id
  from t3_tokens t join t3_sessoes s on s.session_id = t.session_id
  where t.token = p_token and t.tipo = 'access' and t.expira_em > now() and s.expira_em > now()
$$;

create or replace function t3_novos_tokens(p_session uuid) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare a text := encode(gen_random_bytes(24), 'hex'); r text := encode(gen_random_bytes(24), 'hex');
begin
  insert into t3_tokens values (a, p_session, 'access',  now() + interval '15 minutes');
  insert into t3_tokens values (r, p_session, 'refresh', now() + interval '7 days');
  return json_build_object('access_token', a, 'refresh_token', r, 'expires_in', 900);
end $$;

-- ============================================================================
-- API pública (RPC) usada pela interface
-- ============================================================================

-- Tema 3: cadastro (cria também a conta e a primeira fatura no Tema 1)
create or replace function t3_cadastrar(p_nome text, p_email text, p_senha text, p_plano int default 3, p_uf text default 'SP')
returns json language plpgsql security definer set search_path = public, extensions as $$
declare v_conta int; v_user bigint; v_email text := lower(trim(p_email));
begin
  if length(coalesce(p_senha, '')) < 6 then raise exception 'A senha precisa ter pelo menos 6 caracteres'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'E-mail inválido'; end if;
  if exists (select 1 from t3_usuarios where email = v_email) then raise exception 'E-mail já cadastrado'; end if;
  if (select count(*) from t3_usuarios where criado_em > now() - interval '1 hour') > 300 then
    raise exception 'Muitos cadastros agora. Tente de novo mais tarde.'; end if;
  v_conta := nextval('t1_contas_online_seq');
  insert into t1_contas values (v_conta, left(coalesce(nullif(trim(p_nome), ''), split_part(v_email, '@', 1)), 100),
                                v_email, upper(left(coalesce(p_uf, 'SP'), 2)), p_plano, current_date, null);
  insert into t1_faturas (conta_id, plano_id, competencia, data_vencimento, valor, forma_pagamento, status, data_pagamento)
  values (v_conta, p_plano, date_trunc('month', current_date)::date, current_date + 5,
          t1_preco(p_plano, current_date), 'pix', 'paga', current_date);
  insert into t3_usuarios (nome, email, senha_hash, conta_id)
  values (left(coalesce(nullif(trim(p_nome), ''), split_part(v_email, '@', 1)), 100), v_email, crypt(p_senha, gen_salt('bf')), v_conta)
  returning user_id into v_user;
  return json_build_object('user_id', v_user, 'conta_id', v_conta);
end $$;

-- Tema 3: login -> sessão + tokens
create or replace function t3_entrar(p_email text, p_senha text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare u t3_usuarios; v_sessao uuid;
begin
  select * into u from t3_usuarios where email = lower(trim(p_email));
  if u.user_id is null or u.senha_hash <> crypt(p_senha, u.senha_hash) then raise exception 'E-mail ou senha inválidos'; end if;
  delete from t3_sessoes where expira_em < now();
  insert into t3_sessoes (user_id, expira_em) values (u.user_id, now() + interval '7 days') returning session_id into v_sessao;
  return json_build_object('user_id', u.user_id, 'session_id', v_sessao, 'nome', u.nome, 'email', u.email)::jsonb
         || t3_novos_tokens(v_sessao)::jsonb;
end $$;

create or replace function t3_renovar(p_refresh text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare v_sessao uuid;
begin
  select t.session_id into v_sessao from t3_tokens t join t3_sessoes s using (session_id)
  where t.token = p_refresh and t.tipo = 'refresh' and t.expira_em > now() and s.expira_em > now();
  if v_sessao is null then raise exception 'Sessão expirada'; end if;
  delete from t3_tokens where token = p_refresh;
  return t3_novos_tokens(v_sessao);
end $$;

create or replace function t3_validar(p_token text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare s record;
begin
  select * into s from t3_sessao(p_token);
  if s.session_id is null then raise exception 'Sessão expirada'; end if;
  return json_build_object('session_id', s.session_id, 'user_id', s.user_id);
end $$;

create or replace function t3_sair(p_token text) returns void
language sql security definer set search_path = public, extensions as $$
  delete from t3_sessoes where session_id = (select session_id from t3_sessao(p_token))
$$;

-- Tema 3: progresso e "continuar assistindo"
create or replace function t3_salvar_progresso(p_token text, p_conteudo text, p_posicao int) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare s record;
begin
  select * into s from t3_sessao(p_token);
  if s.session_id is null then raise exception 'Sessão expirada'; end if;
  insert into t3_progresso values (s.user_id, left(p_conteudo, 120), greatest(p_posicao, 0), now())
  on conflict (user_id, content_id) do update set posicao = excluded.posicao, ultimo_acesso = now();
  return json_build_object('content_id', p_conteudo, 'position', p_posicao);
end $$;

create or replace function t3_progresso_de(p_token text, p_conteudo text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare s record; r t3_progresso;
begin
  select * into s from t3_sessao(p_token);
  if s.session_id is null then raise exception 'Sessão expirada'; end if;
  select * into r from t3_progresso where user_id = s.user_id and content_id = p_conteudo;
  if r.user_id is null then return null; end if;
  return json_build_object('content_id', r.content_id, 'position', r.posicao, 'last_access', r.ultimo_acesso);
end $$;

create or replace function t3_continuar(p_token text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare s record;
begin
  select * into s from t3_sessao(p_token);
  if s.session_id is null then raise exception 'Sessão expirada'; end if;
  return coalesce((select json_agg(json_build_object('content_id', content_id, 'position', posicao, 'last_access', ultimo_acesso)
                                   order by ultimo_acesso desc)
                   from (select * from t3_progresso where user_id = s.user_id order by ultimo_acesso desc limit 10) x), '[]'::json);
end $$;

-- Tema 1: minha conta (plano, preço vigente e faturas) e troca de plano
create or replace function t1_minha_conta(p_token text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare s record; c t1_contas;
begin
  select * into s from t3_sessao(p_token);
  if s.session_id is null then raise exception 'Sessão expirada'; end if;
  select ct.* into c from t1_contas ct join t3_usuarios u on u.conta_id = ct.conta_id where u.user_id = s.user_id;
  return json_build_object(
    'conta_id', c.conta_id, 'nome', c.nome, 'uf', c.uf, 'data_cadastro', c.data_cadastro,
    'plano', (select row_to_json(p) from t1_planos p where p.plano_id = c.plano_id),
    'preco_atual', t1_preco(c.plano_id, current_date),
    'planos', (select json_agg(json_build_object('plano_id', p.plano_id, 'nome', p.nome, 'qualidade', p.qualidade,
                                                 'telas', p.telas, 'anuncios', p.anuncios, 'plan_tier', p.plan_tier,
                                                 'preco', t1_preco(p.plano_id, current_date)) order by p.plano_id) from t1_planos p),
    'faturas', coalesce((select json_agg(json_build_object('competencia', f.competencia, 'valor', f.valor, 'status', f.status,
                                                           'forma_pagamento', f.forma_pagamento, 'plano', p.nome)
                                         order by f.competencia desc)
                         from t1_faturas f join t1_planos p on p.plano_id = f.plano_id where f.conta_id = c.conta_id), '[]'::json));
end $$;

create or replace function t1_trocar_plano(p_token text, p_plano int) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare s record; v_conta int;
begin
  select * into s from t3_sessao(p_token);
  if s.session_id is null then raise exception 'Sessão expirada'; end if;
  if not exists (select 1 from t1_planos where plano_id = p_plano) then raise exception 'Plano inválido'; end if;
  select conta_id into v_conta from t3_usuarios where user_id = s.user_id;
  update t1_contas set plano_id = p_plano where conta_id = v_conta;
  -- a fatura do mês passa a refletir o plano novo
  update t1_faturas set plano_id = p_plano, valor = t1_preco(p_plano, current_date)
  where conta_id = v_conta and competencia = date_trunc('month', current_date)::date;
  return t1_minha_conta(p_token);
end $$;

-- Tema 1: painel com as consultas do relatório (Q1 a Q4), executadas no banco
create or replace function t1_painel() returns json
language sql stable security definer set search_path = public, extensions as $$
  select json_build_object(
    'contas',   (select count(*) from t1_contas),
    'faturas',  (select count(*) from t1_faturas),
    'faturamento_total', (select sum(valor) from t1_faturas where status = 'paga'),
    'mensal', (select json_agg(x order by mes) from (
        select competencia as mes, round(sum(valor), 2) as faturamento, count(distinct conta_id) as assinantes,
               round(sum(valor) / count(distinct conta_id), 2) as ticket_medio
        from t1_faturas where status = 'paga' and competencia <= '2025-12-01'
        group by competencia) x),
    'por_plano', (select json_agg(x) from (
        select p.nome as plano, round(sum(f.valor), 2) as faturamento
        from t1_faturas f join t1_planos p on p.plano_id = f.plano_id
        where f.status = 'paga' group by p.nome order by 2 desc) x),
    'inadimplencia', (select json_agg(x) from (
        select forma_pagamento, count(*) as faturas,
               round(100.0 * avg((status <> 'paga')::int), 2) as pct_nao_paga,
               round(coalesce(sum(valor) filter (where status <> 'paga'), 0), 2) as valor_em_aberto
        from t1_faturas group by forma_pagamento order by pct_nao_paga desc) x),
    'top_uf', (select json_agg(x) from (
        select c.uf, count(distinct c.conta_id) as contas, round(sum(f.valor), 2) as faturamento
        from t1_faturas f join t1_contas c on c.conta_id = f.conta_id
        where f.status = 'paga' group by c.uf order by faturamento desc limit 10) x),
    'churn_pct', (select round(100.0 * avg((data_cancelamento is not null)::int), 1) from t1_contas where conta_id < 1000000)
  )
$$;

-- Tema 5: ingestão de telemetria (só de sessões válidas) e resumo para o painel
create or replace function t5_registrar(p_token text, p jsonb) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare s record;
begin
  select * into s from t3_sessao(p_token);
  if s.session_id is null then raise exception 'Sessão expirada'; end if;
  insert into t5_telemetria (session_id, user_id, media_id, plan_tier, device, network, cdn_node, bitrate_kbps,
                             buffer_health_s, rebuffer_ms, dropped_frames, latency_ms, resolution, status)
  values (s.session_id, s.user_id, left(p->>'media_id', 120), left(p->>'plan_tier', 10), left(p->>'device', 20),
          left(p->>'network', 20), left(p->>'cdn_node', 30), (p->>'bitrate_kbps')::int, (p->>'buffer_health_s')::real,
          (p->>'rebuffer_ms')::int, (p->>'dropped_frames')::int, (p->>'latency_ms')::int, left(p->>'resolution', 10),
          left(p->>'status', 12));
  delete from t5_telemetria where ts < now() - interval '7 days';  -- retenção de 7 dias (como o raw_7d do Tema 5)
end $$;

create or replace function t5_resumo() returns json
language sql stable security definer set search_path = public, extensions as $$
  select json_build_object(
    'eventos_1h', (select count(*) from t5_telemetria where ts > now() - interval '1 hour'),
    'sessoes_ativas', (select count(distinct session_id) from t5_telemetria where ts > now() - interval '2 minutes'),
    'por_plano', (select json_agg(x) from (
        select plan_tier, round(avg(bitrate_kbps)) as bitrate_medio, round(avg(buffer_health_s)::numeric, 1) as buffer_medio,
               count(*) filter (where status = 'buffering') as travamentos, count(*) as eventos
        from t5_telemetria where ts > now() - interval '1 hour' group by plan_tier order by plan_tier) x),
    'por_minuto', (select json_agg(x order by minuto) from (
        select date_trunc('minute', ts) as minuto, round(avg(bitrate_kbps)) as bitrate_medio, count(*) as eventos
        from t5_telemetria where ts > now() - interval '30 minutes' group by 1) x)
  )
$$;

create or replace function t3_saude() returns json language sql stable as $$ select json_build_object('ok', true) $$;

-- Só as funções públicas ficam disponíveis para o navegador
revoke all on all functions in schema public from anon, authenticated;
grant execute on function t3_cadastrar(text, text, text, int, text), t3_entrar(text, text), t3_renovar(text),
  t3_validar(text), t3_sair(text), t3_salvar_progresso(text, text, int), t3_progresso_de(text, text), t3_continuar(text),
  t1_minha_conta(text), t1_trocar_plano(text, int), t1_painel(), t5_registrar(text, jsonb), t5_resumo(), t3_saude()
  to anon, authenticated;
