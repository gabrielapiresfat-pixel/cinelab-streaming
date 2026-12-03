-- ============================================================================
-- Laboratório "ver na prática" (aba Painéis): consultas reais e inspeção ao vivo.
-- Só consultas pré-definidas: o navegador escolhe pelo nome, nunca envia SQL.
-- ============================================================================

-- Tema 1: executa uma das consultas do relatório (ou uma demonstração de integridade)
create or replace function t1_executar(p_nome text, p_explicar boolean default false)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare
  v_sql text; v_res json; v_ini timestamptz; v_plano text := ''; r record; v_erro text;
begin
  v_sql := case p_nome
    when 'q1_mensal' then
'SELECT competencia AS mes,
       ROUND(SUM(valor), 2)                            AS faturamento,
       COUNT(DISTINCT conta_id)                        AS assinantes,
       ROUND(SUM(valor) / COUNT(DISTINCT conta_id), 2) AS ticket_medio
FROM t1_faturas
WHERE status = ''paga'' AND competencia BETWEEN ''2025-01-01'' AND ''2025-12-01''
GROUP BY competencia
ORDER BY competencia'
    when 'q2_plano' then
'SELECT p.nome AS plano, ROUND(SUM(f.valor), 2) AS faturamento, COUNT(*) AS faturas_pagas
FROM t1_faturas f
JOIN t1_planos p ON p.plano_id = f.plano_id
WHERE f.status = ''paga''
GROUP BY p.nome
ORDER BY faturamento DESC'
    when 'q3_inadimplencia' then
'SELECT forma_pagamento,
       COUNT(*) AS faturas,
       ROUND(100.0 * AVG((status <> ''paga'')::INT), 2) AS pct_nao_paga,
       ROUND(SUM(valor) FILTER (WHERE status <> ''paga''), 2) AS valor_em_aberto
FROM t1_faturas
GROUP BY forma_pagamento
ORDER BY pct_nao_paga DESC'
    when 'q4_uf' then
'SELECT c.uf, COUNT(DISTINCT c.conta_id) AS contas, ROUND(SUM(f.valor), 2) AS faturamento
FROM t1_faturas f
JOIN t1_contas c ON c.conta_id = f.conta_id
WHERE f.status = ''paga''
GROUP BY c.uf
ORDER BY faturamento DESC
LIMIT 10'
    when 'q5_churn' then
'SELECT p.nome AS plano, COUNT(*) AS contas,
       COUNT(c.data_cancelamento) AS cancelaram,
       ROUND(100.0 * COUNT(c.data_cancelamento) / COUNT(*), 1) AS pct_churn
FROM t1_contas c
JOIN t1_planos p ON p.plano_id = c.plano_id
WHERE c.conta_id < 1000000
GROUP BY p.nome
ORDER BY pct_churn DESC'
    when 'q6_reajuste' then
'SELECT p.nome AS plano, h.vigencia_inicio, h.vigencia_fim, h.preco
FROM t1_historico_precos h
JOIN t1_planos p ON p.plano_id = h.plano_id
ORDER BY p.plano_id, h.vigencia_inicio'
    when 'q7_assinante' then
'SELECT c.nome, p.nome AS plano, f.competencia, f.valor, f.forma_pagamento, f.status
FROM t1_contas c
JOIN t1_planos p  ON p.plano_id = c.plano_id
JOIN t1_faturas f ON f.conta_id = c.conta_id
WHERE c.email = ''sofia.15225@email.com''
ORDER BY f.competencia DESC
LIMIT 12'
    else null end;

  -- Demonstrações de integridade: o banco recusa dados inválidos (nada é gravado)
  if p_nome in ('i1_duplicada', 'i2_status', 'i3_orfa') then
    v_sql := case p_nome
      when 'i1_duplicada' then 'INSERT INTO t1_faturas (conta_id, plano_id, competencia, data_vencimento, valor, forma_pagamento, status)
VALUES (15225, 1, ''2025-12-01'', ''2025-12-10'', 20.90, ''pix'', ''paga'');
-- a conta 15225 já tem fatura de dez/2025: UNIQUE (conta_id, competencia)'
      when 'i2_status' then 'INSERT INTO t1_faturas (conta_id, plano_id, competencia, data_vencimento, valor, forma_pagamento, status)
VALUES (15225, 1, ''2026-01-01'', ''2026-01-10'', 20.90, ''pix'', ''atrasada'');
-- status só pode ser paga, pendente ou falhou: CHECK'
      else 'INSERT INTO t1_faturas (conta_id, plano_id, competencia, data_vencimento, valor, forma_pagamento, status)
VALUES (999999, 1, ''2026-01-01'', ''2026-01-10'', 20.90, ''pix'', ''paga'');
-- não existe a conta 999999: FOREIGN KEY'
    end;
    v_ini := clock_timestamp();
    begin
      execute split_part(v_sql, ';', 1);
      raise exception 'nao_deveria_gravar';
    exception
      when unique_violation or check_violation or foreign_key_violation then
        v_erro := SQLERRM;
        return json_build_object('sql', v_sql, 'recusado', true, 'erro', v_erro,
                                 'ms', round(extract(epoch from clock_timestamp() - v_ini) * 1000, 2));
    end;
  end if;

  if v_sql is null then raise exception 'Consulta desconhecida'; end if;
  v_ini := clock_timestamp();
  execute 'SELECT coalesce(json_agg(x), ''[]''::json) FROM (' || v_sql || ') x' into v_res;
  if p_explicar then
    for r in execute 'EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF, SUMMARY OFF) ' || v_sql loop
      v_plano := v_plano || r."QUERY PLAN" || E'\n';
    end loop;
  end if;
  return json_build_object('sql', v_sql, 'linhas', v_res, 'plano', v_plano,
                           'ms', round(extract(epoch from clock_timestamp() - v_ini) * 1000, 2));
end $$;

-- Tema 3: mostra as "chaves" da sua sessão como estariam no Redis, com o TTL restante
create or replace function t3_inspecionar(p_token text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare s record;
begin
  select * into s from t3_sessao(p_token);
  if s.session_id is null then raise exception 'Sessão expirada'; end if;
  return json_build_object(
    'chaves', (
      select json_agg(k order by ordem) from (
        select 1 as ordem, 'session:' || ss.session_id as chave, 'string' as tipo, ss.user_id::text as valor,
               greatest(0, extract(epoch from ss.expira_em - now()))::int as ttl
        from t3_sessoes ss where ss.session_id = s.session_id
        union all
        select 2, 'user_sessions:' || s.user_id, 'set', count(*)::text || ' sessões ativas', null
        from t3_sessoes where user_id = s.user_id and expira_em > now()
        union all
        select 3 + (t.tipo = 'refresh')::int, t.tipo || ':' || left(t.token, 10) || '…', 'string', t.session_id::text,
               greatest(0, extract(epoch from t.expira_em - now()))::int
        from t3_tokens t where t.session_id = s.session_id and t.expira_em > now()
        union all
        select 5, 'progress:' || p.user_id || ':' || p.content_id, 'hash',
               'position ' || p.posicao || ', last_access ' || to_char(p.ultimo_acesso at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI:SS'), null
        from t3_progresso p where p.user_id = s.user_id
        union all
        select 6, 'continue:' || s.user_id, 'zset',
               coalesce((select string_agg(content_id, ', ' order by ultimo_acesso desc) from t3_progresso where user_id = s.user_id), '(vazio)'), null
      ) k)
  );
end $$;

-- Tema 5: últimos pontos gravados das suas sessões
create or replace function t5_pontos(p_token text, p_limite int default 60) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare s record;
begin
  select * into s from t3_sessao(p_token);
  if s.session_id is null then raise exception 'Sessão expirada'; end if;
  return coalesce((select json_agg(x order by ts) from (
    select ts, session_id, media_id, plan_tier, resolution, status, bitrate_kbps, buffer_health_s, rebuffer_ms, dropped_frames, latency_ms
    from t5_telemetria where user_id = s.user_id order by ts desc limit least(greatest(p_limite, 1), 200)) x), '[]'::json);
end $$;

grant execute on function t1_executar(text, boolean), t3_inspecionar(text), t5_pontos(text, int) to anon, authenticated;
