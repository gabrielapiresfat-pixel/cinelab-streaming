#!/bin/bash
# Copia os CSVs para o container e faz a carga em massa com \copy
set -e
C=postgres-lab

for f in planos historico_precos contas faturas; do
    sudo docker cp $f.csv $C:/$f.csv
done
sudo docker cp criar_tabelas.sql $C:/criar_tabelas.sql

sudo docker exec -i $C psql -U admin -d lab_dados -f /criar_tabelas.sql
sudo docker exec -i $C psql -U admin -d lab_dados <<'SQL'
\timing on
\copy planos FROM '/planos.csv' CSV HEADER
\copy historico_precos FROM '/historico_precos.csv' CSV HEADER
\copy contas FROM '/contas.csv' CSV HEADER
\copy faturas(conta_id, plano_id, competencia, data_vencimento, valor, forma_pagamento, status, data_pagamento) FROM '/faturas.csv' CSV HEADER
SQL
