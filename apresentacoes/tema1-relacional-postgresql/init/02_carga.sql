\timing on
\copy planos FROM '/dados/planos.csv' CSV HEADER
\copy historico_precos FROM '/dados/historico_precos.csv' CSV HEADER
\copy contas(conta_id, nome, email, uf, plano_id, data_cadastro, data_cancelamento) FROM '/dados/contas.csv' CSV HEADER
\copy faturas(conta_id, plano_id, competencia, data_vencimento, valor, forma_pagamento, status, data_pagamento) FROM '/dados/faturas.csv' CSV HEADER
