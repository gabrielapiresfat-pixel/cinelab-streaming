#!/bin/sh
# Carrega os CSVs do Tema 1 (gerados pelo gerar_dados.py do grupo) no PostgreSQL, só se ainda estiver vazio.
set -e
export PGPASSWORD=admin
P="psql -h t1-postgres -U admin -d lab_dados -v ON_ERROR_STOP=1"
if [ "$($P -tAc 'select count(*) from faturas')" = "0" ]; then
  $P -c "COPY planos FROM '/dados/planos.csv' CSV HEADER"
  $P -c "COPY historico_precos FROM '/dados/historico_precos.csv' CSV HEADER"
  $P -c "COPY contas FROM '/dados/contas.csv' CSV HEADER"
  $P -c "COPY faturas(conta_id, plano_id, competencia, data_vencimento, valor, forma_pagamento, status, data_pagamento) FROM '/dados/faturas.csv' CSV HEADER"
  echo "Tema 1: dados carregados"
else
  echo "Tema 1: dados já estavam carregados"
fi
