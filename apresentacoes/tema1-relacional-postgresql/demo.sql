-- Demonstração do Tema 1.  Uso:  docker exec -i postgres-lab psql -U admin -d lab_dados < demo.sql
-- Escolhe uma fatura pendente de uma conta ativa (:f = fatura, :c = conta)
SELECT f.fatura_id AS f, f.conta_id AS c
  FROM faturas f JOIN contas c USING (conta_id)
 WHERE f.status = 'pendente' AND c.status = 'ativa'
 ORDER BY f.fatura_id LIMIT 1 \gset
\echo '=== Fatura' :f 'da conta' :c

\echo '\n=== 1) INTEGRIDADE: cada comando abaixo DEVE falhar ==='
\set ON_ERROR_STOP off
-- FK: conta inexistente
INSERT INTO faturas(conta_id,plano_id,competencia,data_vencimento,valor,forma_pagamento,status)
VALUES (999999999,1,'2026-01-01','2026-01-10',20.90,'pix','pendente');
-- UNIQUE: segunda cobrança da mesma conta no mesmo mês
INSERT INTO faturas(conta_id,plano_id,competencia,data_vencimento,valor,forma_pagamento,status)
SELECT conta_id,plano_id,competencia,data_vencimento,valor,forma_pagamento,'pendente' FROM faturas WHERE fatura_id = :f;
-- CHECK: status fora da lista
UPDATE faturas SET status = 'estornada' WHERE fatura_id = :f;
-- CHECK: fatura paga sem data de pagamento
UPDATE faturas SET status = 'paga' WHERE fatura_id = :f;
-- UNIQUE: e-mail repetido
INSERT INTO contas(conta_id,nome,email,uf,plano_id,data_cadastro)
SELECT 999999999,'Outra',email,'SP',1,'2025-01-01' FROM contas WHERE conta_id = :c;
-- FK: apagar plano em uso
DELETE FROM planos WHERE plano_id = 1;
\set ON_ERROR_STOP on

\echo '\n=== 2) ACID: cobrança recusada (COMMIT) => fatura falhou + conta suspensa ==='
SELECT processar_cobranca(:f, false);
SELECT c.status AS conta, f.status AS fatura FROM contas c JOIN faturas f USING (conta_id) WHERE f.fatura_id = :f;

\echo '\n=== 3) ROLLBACK: erro no meio desfaz tudo ==='
\set ON_ERROR_STOP off
BEGIN;
  UPDATE faturas SET status = 'paga', data_pagamento = CURRENT_DATE WHERE fatura_id = :f;
  UPDATE contas  SET status = 'ativa' WHERE conta_id = :c;
  SELECT c.status AS conta, f.status AS fatura_dentro_da_transacao FROM contas c JOIN faturas f USING (conta_id) WHERE f.fatura_id = :f;
  UPDATE contas SET status = 'bloqueada' WHERE conta_id = :c;   -- viola o CHECK => transação aborta
ROLLBACK;
\set ON_ERROR_STOP on
SELECT c.status AS conta, f.status AS fatura_apos_rollback FROM contas c JOIN faturas f USING (conta_id) WHERE f.fatura_id = :f;

\echo '\n=== 4) Pagamento aprovado reativa a conta; repetir não cobra de novo ==='
SELECT processar_cobranca(:f, true);
SELECT processar_cobranca(:f, true);
SELECT c.status AS conta, f.status AS fatura FROM contas c JOIN faturas f USING (conta_id) WHERE f.fatura_id = :f;

\echo '\n=== 5) Auditoria: contas suspensas sem fatura em aberto (deve ser 0) ==='
SELECT count(*) AS inconsistentes FROM contas c
 WHERE c.status = 'suspensa'
   AND NOT EXISTS (SELECT 1 FROM faturas f WHERE f.conta_id = c.conta_id AND f.status <> 'paga');
