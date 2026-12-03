# Tema 1 · Assinaturas, Faturamento e Contas (Banco Relacional · SQL)

Grupo: Gabriela Christani Pires e Carolina Fernanda Rodrigues Rabello

Aplica o pipeline de Ciência de Dados do roteiro (extração, carga, transformação e visualização) ao módulo de assinaturas, faturamento e contas da plataforma de streaming. O dataset é o histórico de cobranças mensais dos assinantes: **500.000 faturas de 44.869 contas** entre janeiro de 2023 e dezembro de 2025.

```
Python (gera CSVs)  →  PostgreSQL no Docker (\copy)  →  R + SQL (agrega no banco)  →  ggplot2
```

## Modelo relacional

| Tabela | Conteúdo | Relacionamento |
| :--- | :--- | :--- |
| `planos` | Planos (telas, qualidade, anúncios) | – |
| `historico_precos` | Preço de cada plano por período de vigência | N:1 com planos |
| `contas` | Assinantes: nome, e-mail, UF, cadastro e cancelamento | N:1 com planos |
| `faturas` | Uma cobrança por conta por mês: valor, forma de pagamento, status | N:1 com contas e planos |

Restrições de integridade (`CHECK`, `UNIQUE`, `NOT NULL`, chaves estrangeiras) e índices em `faturas(competencia)` e `faturas(status)`. A tabela `historico_precos` registra o reajuste de maio de 2024 (R$ 18,90/39,90/55,90 → R$ 20,90/44,90/59,90).

## Arquivos

| Arquivo | Etapa |
| :--- | :--- |
| `gerar_dados.py` | Extract: gera `planos.csv`, `historico_precos.csv`, `contas.csv` e `faturas.csv` (semente fixa, resultado reproduzível) |
| `docker-compose.yml` | PostgreSQL 15 no container `postgres-lab` |
| `criar_tabelas.sql` | Criação das tabelas, restrições e índices |
| `carga.sh` | Load: cria as tabelas e faz a carga em massa com `\copy` |
| `analise.R` | Transform + visualização: consultas SQL executadas no banco e gráficos com ggplot2 |

## Como rodar

```bash
pip install numpy pandas
python gerar_dados.py          # ~3 s → 44.869 contas | 500.000 faturas geradas
docker compose up -d           # sobe o PostgreSQL
bash carga.sh                  # cria as tabelas e carrega os CSVs
PG_HOST=localhost Rscript analise.R   # consultas e gráficos (.png)
```

No R: `install.packages(c("DBI", "RPostgres", "ggplot2", "scales"))`.

## Principais resultados

| Indicador | Valor |
| :--- | :--- |
| Faturamento total (faturas pagas) | R$ 19,06 milhões |
| Faturamento mensal | de R$ 24,6 mil (jan/2023) a R$ 1,02 milhão (dez/2025) |
| Efeito do reajuste (abr → mai/2024) | receita +16,9%, ticket médio de R$ 37,39 para R$ 41,28 |
| Inadimplência | boleto 13,1% · débito 5,9% · crédito 4,4% · Pix 2,95% |
| Cancelamentos (churn) | 18.284 de 44.869 contas (40,7%) |
| Estado com maior receita | SP, com R$ 4,9 milhões |

## Papel no sistema integrado

O plano da conta vira o `plan_tier` da telemetria do Tema 5 (`basic` = Padrão com anúncios, `hd` = Padrão, `4k` = Premium), que define a qualidade máxima de vídeo no player do CineLab.
