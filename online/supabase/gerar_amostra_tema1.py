"""Gera 02_dados_tema1.sql: planos, preços e uma amostra das contas/faturas do Tema 1.

Rode depois de ../../apresentacoes/tema1-relacional-postgresql/gerar_dados.py (usa os CSVs dele).
Amostra: 1 a cada 15 contas (~3 mil contas e todas as faturas delas), para caber no plano grátis.
"""
import sys
import pandas as pd

pasta = sys.argv[1] if len(sys.argv) > 1 else "."
contas = pd.read_csv(f"{pasta}/contas.csv")
faturas = pd.read_csv(f"{pasta}/faturas.csv")
contas = contas[contas.conta_id % 15 == 0]
faturas = faturas[faturas.conta_id.isin(contas.conta_id)]

def q(v):
    if pd.isna(v):
        return "null"
    return "'" + str(v).replace("'", "''") + "'"

out = open("02_dados_tema1.sql", "w", encoding="utf-8")
out.write("""-- Dados do Tema 1 (amostra do dataset de 500 mil faturas)
insert into t1_planos values
 (1, 'Padrão com anúncios', 2, 'Full HD', true, 'basic'),
 (2, 'Padrão', 2, 'Full HD', false, 'hd'),
 (3, 'Premium', 4, '4K + HDR', false, '4k')
on conflict do nothing;
insert into t1_historico_precos values
 (1, '2023-01-01', '2024-04-30', 18.90), (2, '2023-01-01', '2024-04-30', 39.90), (3, '2023-01-01', '2024-04-30', 55.90),
 (1, '2024-05-01', null, 20.90), (2, '2024-05-01', null, 44.90), (3, '2024-05-01', null, 59.90)
on conflict do nothing;
""")
for i in range(0, len(contas), 1000):
    bloco = contas.iloc[i:i + 1000]
    out.write("insert into t1_contas values\n" + ",\n".join(
        f"({r.conta_id},{q(r.nome)},{q(r.email)},{q(r.uf)},{r.plano_id},{q(r.data_cadastro)},{q(r.data_cancelamento)})"
        for r in bloco.itertuples()) + "\non conflict do nothing;\n")
for i in range(0, len(faturas), 2000):
    bloco = faturas.iloc[i:i + 2000]
    out.write("insert into t1_faturas (conta_id, plano_id, competencia, data_vencimento, valor, forma_pagamento, status, data_pagamento) values\n" + ",\n".join(
        f"({r.conta_id},{r.plano_id},{q(r.competencia)},{q(r.data_vencimento)},{r.valor},{q(r.forma_pagamento)},{q(r.status)},{q(r.data_pagamento)})"
        for r in bloco.itertuples()) + "\non conflict do nothing;\n")
out.close()
print(len(contas), "contas |", len(faturas), "faturas")
