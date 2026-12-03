-- Contas de teste: todas as contas da amostra do Tema 1 ganham login no Tema 3
-- com a mesma senha de teste ("teste123"), além da conta de demonstração.
-- Assim qualquer pessoa entra com o e-mail de um assinante e vê o histórico real de faturas.

do $$
declare v_hash text := extensions.crypt('teste123', extensions.gen_salt('bf'));
        v_conta int;
begin
  insert into t3_usuarios (nome, email, senha_hash, conta_id)
  select c.nome, c.email, v_hash, c.conta_id
  from t1_contas c
  where c.conta_id < 1000000
  on conflict (email) do nothing;

  -- conta de demonstração (plano Premium)
  select conta_id into v_conta from t1_contas where email = 'demo@cinelab.com';
  if v_conta is null then
    v_conta := nextval('t1_contas_online_seq');
    insert into t1_contas values (v_conta, 'Demonstração', 'demo@cinelab.com', 'SP', 3, current_date, null);
    insert into t1_faturas (conta_id, plano_id, competencia, data_vencimento, valor, forma_pagamento, status, data_pagamento)
    values (v_conta, 3, date_trunc('month', current_date)::date, current_date + 5, t1_preco(3, current_date), 'pix', 'paga', current_date);
  end if;
  insert into t3_usuarios (nome, email, senha_hash, conta_id) values ('Demonstração', 'demo@cinelab.com', v_hash, v_conta)
  on conflict (email) do update set senha_hash = excluded.senha_hash;
end $$;
