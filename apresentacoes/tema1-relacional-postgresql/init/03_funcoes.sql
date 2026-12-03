-- Conta cancelada no CSV => status 'cancelada'
UPDATE contas SET status = 'cancelada' WHERE data_cancelamento IS NOT NULL;
ANALYZE;

-- Cobrança: fatura e status da conta mudam na MESMA transação.
-- FOR UPDATE trava a fatura; repetir a chamada é seguro (idempotente).
CREATE OR REPLACE FUNCTION processar_cobranca(p_fatura INT, p_aprovada BOOLEAN)
RETURNS TEXT LANGUAGE plpgsql AS $$
DECLARE v_conta INT; v_status TEXT;
BEGIN
  SELECT conta_id, status INTO v_conta, v_status
    FROM faturas WHERE fatura_id = p_fatura FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'fatura % inexistente', p_fatura; END IF;
  IF v_status = 'paga' THEN RETURN 'ja_paga'; END IF;

  IF p_aprovada THEN
    UPDATE faturas SET status = 'paga', data_pagamento = CURRENT_DATE WHERE fatura_id = p_fatura;
    UPDATE contas  SET status = 'ativa'    WHERE conta_id = v_conta AND status = 'suspensa';
    RETURN 'paga';
  ELSE
    UPDATE faturas SET status = 'falhou' WHERE fatura_id = p_fatura;
    UPDATE contas  SET status = 'suspensa' WHERE conta_id = v_conta AND status = 'ativa';
    RETURN 'falhou';
  END IF;
END $$;
