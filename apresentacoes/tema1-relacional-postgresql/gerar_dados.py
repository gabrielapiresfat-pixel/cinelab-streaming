"""
Tema 1 - Assinaturas, Faturamento e Contas (Banco Relacional - SQL)
Plataforma de streaming de vídeo (estilo Netflix)


Etapa EXTRACT: monta o catálogo de planos (com o histórico de preços de
referência do mercado brasileiro) e gera um histórico de 500.000 faturas
mensais, com contas, cancelamentos, formas de pagamento e inadimplência.
Saída: planos.csv, historico_precos.csv, contas.csv, faturas.csv
"""
import os
import unicodedata
import numpy as np
import pandas as pd


os.makedirs("dados", exist_ok=True)   # pasta lida pelo container
np.random.seed(42)
N_FATURAS = 500_000


# ---------------------------------------------------------------
# 1. Catálogo de planos e histórico de preços (reajuste em mai/2024)
# ---------------------------------------------------------------
planos = pd.DataFrame({
      "plano_id":    [1, 2, 3],
      "nome":        ["Padrão com anúncios", "Padrão", "Premium"],
      "telas":       [2, 2, 4],
      "qualidade": ["Full HD", "Full HD", "4K + HDR"],
      "anuncios":    [True, False, False],
})


historico_precos = pd.DataFrame({
      "plano_id":           [1, 2, 3, 1, 2, 3],
      "vigencia_inicio": ["2023-01-01"] * 3 + ["2024-05-01"] * 3,
      "vigencia_fim":       ["2024-04-30"] * 3 + [None] * 3,
      "preco":              [18.90, 39.90, 55.90, 20.90, 44.90, 59.90],
})


def preco_vigente(plano, competencia):
      """Preço do plano na competência (mês) informada."""
      reajuste = competencia >= np.datetime64("2024-05-01")
      tabela_antiga = np.array([0, 18.90, 39.90, 55.90])
      tabela_nova = np.array([0, 20.90, 44.90, 59.90])
      return np.where(reajuste, tabela_nova[plano], tabela_antiga[plano])


# ---------------------------------------------------------------
# 2. Contas (assinantes)
# ---------------------------------------------------------------
meses = pd.date_range("2023-01-01", "2025-12-01", freq="MS").values
n_meses = len(meses)


n_contas = 60_000       # gera a mais e corta quando atingir 500 mil faturas


# Mais cadastros com o passar do tempo (crescimento da base)
peso_mes = np.linspace(1.0, 2.2, n_meses)
mes_ini = np.random.choice(n_meses, size=n_contas, p=peso_mes / peso_mes.sum())


# Plano escolhido: o plano com anúncios ganha espaço ao longo do tempo
frac = mes_ini / (n_meses - 1)
p_anuncio = 0.25 + 0.20 * frac
p_premium = 0.22 - 0.04 * frac
sorteio = np.random.rand(n_contas)
plano = np.where(sorteio < p_anuncio, 1,
                   np.where(sorteio < p_anuncio + p_premium, 3, 2))


# Churn mensal por plano (anúncios cancela mais)
churn = np.array([0, 0.055, 0.035, 0.025])[plano]
duracao = np.random.geometric(churn)                    # meses pagos
mes_fim = np.minimum(mes_ini + duracao - 1, n_meses - 1)
cancelou = (mes_ini + duracao - 1) <= (n_meses - 2)     # cancelou antes de dez/25


ufs = ["SP", "MG", "RJ", "BA", "PR", "RS", "PE", "CE", "PA", "SC",
        "GO", "MA", "AM", "ES", "PB", "RN", "MT", "AL", "PI", "DF",
        "MS", "SE", "RO", "TO", "AC", "AP", "RR"]
pop = np.array([46.0, 20.5, 16.1, 14.1, 11.4, 10.9, 9.1, 8.8, 8.1, 7.6,
                  7.1, 6.8, 3.9, 3.8, 4.0, 3.3, 3.7, 3.1, 3.3, 2.8,
                  2.8, 2.2, 1.6, 1.5, 0.8, 0.7, 0.6])
# Penetração do streaming maior nos estados mais urbanizados
pop = pop * np.where(np.isin(ufs, ["SP", "RJ", "DF", "SC", "PR", "RS"]), 1.3, 1.0)
uf = np.random.choice(ufs, size=n_contas, p=pop / pop.sum())


nomes = np.array(["Ana", "Bruno", "Carla", "Diego", "Eduarda", "Felipe", "Gabriela",
                    "Henrique", "Isabela", "João", "Larissa", "Lucas", "Mariana",
                    "Mateus", "Natália", "Pedro", "Rafaela", "Rodrigo", "Sofia", "Thiago",
                    "Vitória", "Gustavo", "Beatriz", "Caio", "Juliana", "Marcos"])
sobrenomes = np.array(["Silva", "Santos", "Oliveira", "Souza", "Rodrigues", "Ferreira",
                           "Alves", "Pereira", "Lima", "Gomes", "Costa", "Ribeiro",
                           "Martins", "Carvalho", "Almeida", "Lopes", "Soares", "Araújo"])
n1 = np.random.choice(nomes, n_contas)
n2 = np.random.choice(sobrenomes, n_contas)
conta_id = np.arange(1, n_contas + 1)


contas = pd.DataFrame({
     "conta_id": conta_id,
     "nome": pd.Series(n1) + " " + pd.Series(n2),
     "email": [unicodedata.normalize("NFKD", f"{a.lower()}.{i}@email.com")
                 .encode("ascii", "ignore").decode() for a, i in zip(n1, conta_id)],
     "uf": uf,
     "plano_id": plano,
     "mes_ini": mes_ini,
     "mes_fim": mes_fim,
     "cancelou": cancelou,
})
dia_cad = np.random.randint(0, 28, n_contas).astype("timedelta64[D]")
contas["data_cadastro"] = meses[mes_ini] + dia_cad


# ---------------------------------------------------------------
# 3. Faturas: uma por conta por mês ativo (vetorizado)
# ---------------------------------------------------------------
n_fat_conta = mes_fim - mes_ini + 1
acumulado = np.cumsum(n_fat_conta)
ultima = np.searchsorted(acumulado, N_FATURAS)         # última conta necessária
contas = contas.iloc[: ultima + 1].copy()
n_fat_conta = n_fat_conta[: ultima + 1].copy()
excesso = acumulado[ultima] - N_FATURAS
n_fat_conta[-1] -= excesso                               # ajusta para 500.000 exatas
contas.iloc[-1, contas.columns.get_loc("mes_fim")] -= excesso
contas.iloc[-1, contas.columns.get_loc("cancelou")] = False


idx = np.repeat(np.arange(len(contas)), n_fat_conta)
offset = np.arange(len(idx)) - np.repeat(np.cumsum(n_fat_conta) - n_fat_conta,
   n_fat_conta)
mes_fat = contas["mes_ini"].values[idx] + offset
competencia = meses[mes_fat]
plano_fat = contas["plano_id"].values[idx]
dia_venc = (contas["data_cadastro"].values[idx] - meses[contas["mes_ini"].values[idx]])


valor = preco_vigente(plano_fat, competencia)
# Promoção: 20% dos novos assinantes pagam metade na primeira fatura
primeira = offset == 0
promo = primeira & (np.random.rand(len(idx)) < 0.20)
valor = np.where(promo, valor * 0.5, valor).round(2)


formas = np.array(["cartao_credito", "pix", "boleto", "cartao_debito"])
forma_conta = np.random.choice(formas, size=len(contas), p=[0.68, 0.19, 0.08, 0.05])
forma = forma_conta[idx]


# Status: chance de falha/pendência depende da forma de pagamento
p_falha = pd.Series(forma).map({"cartao_credito": 0.035, "pix": 0.010,
                                "boleto": 0.060, "cartao_debito": 0.045}).values
p_pend = pd.Series(forma).map({"cartao_credito": 0.010, "pix": 0.020,
                               "boleto": 0.070, "cartao_debito": 0.015}).values
r = np.random.rand(len(idx))
status = np.where(r < p_falha, "falhou", np.where(r < p_falha + p_pend, "pendente", "paga"))


vencimento = competencia + dia_venc
atraso = np.random.randint(-3, 6, len(idx)).astype("timedelta64[D]")
data_pag = pd.Series(np.where(status == "paga", vencimento + atraso, np.datetime64("NaT", "D")))


faturas = pd.DataFrame({
    "conta_id": contas["conta_id"].values[idx],
    "plano_id": plano_fat,
    "competencia": pd.to_datetime(competencia).strftime("%Y-%m-%d"),
    "data_vencimento": pd.to_datetime(vencimento).strftime("%Y-%m-%d"),
    "valor": valor,


       "forma_pagamento": forma,
       "status": status,
       "data_pagamento": pd.to_datetime(data_pag).dt.strftime("%Y-%m-%d"),
})


contas["data_cancelamento"] = np.where(
       contas["cancelou"],
       pd.to_datetime(meses[contas["mes_fim"].values] + np.timedelta64(31, "D")).strftime("%Y-%m-%d"),
       None)
contas["data_cadastro"] = pd.to_datetime(contas["data_cadastro"]).dt.strftime("%Y-%m-%d")
contas = contas[["conta_id", "nome", "email", "uf", "plano_id",
                      "data_cadastro", "data_cancelamento"]]


# ---------------------------------------------------------------
# 4. Exportação
# ---------------------------------------------------------------
planos.to_csv("dados/planos.csv", index=False)
historico_precos.to_csv("dados/historico_precos.csv", index=False)
contas.to_csv("dados/contas.csv", index=False)
faturas.to_csv("dados/faturas.csv", index=False)
print(f"{len(contas):,} contas | {len(faturas):,} faturas geradas")
