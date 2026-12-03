# Tema 1 · Assinaturas, Faturamento e Contas (Banco Relacional · SQL)

Grupo: Gabriela Christani Pires e Carolina Fernanda Rodrigues Rabello

Núcleo transacional da plataforma de streaming: assinantes, planos, preço de cada plano ao longo do tempo e a fatura mensal de cada conta. O dataset é o histórico de cobranças mensais: **500.000 faturas de 44.869 contas** entre janeiro de 2023 e dezembro de 2025.

```
Python (gera CSVs)  →  PostgreSQL no Docker (\copy)  →  R + SQL (agrega no banco)  →  ggplot2
```

## Modelo relacional

| Tabela | Conteúdo | Chaves e restrições |
| :--- | :--- | :--- |
| `planos` | Padrão com anúncios, Padrão e Premium (telas, qualidade, anúncios) | PK; `nome` UNIQUE; `telas > 0` |
| `historico_precos` | Preço de cada plano por período de vigência | PK composta; FK para planos; `preco > 0` |
| `contas` | Assinante: nome, e-mail, UF, plano, cadastro, cancelamento e status (`ativa`, `suspensa`, `cancelada`) | PK; `email` UNIQUE; FK para planos; CHECK no status e nas datas |
| `faturas` | Uma cobrança por conta por mês: valor, forma de pagamento, status | PK; FKs para contas e planos; UNIQUE (`conta_id`, `competencia`); CHECK no status, na forma de pagamento e `chk_paga_tem_data` (fatura paga ⇔ tem data de pagamento) |

A tabela `historico_precos` registra o reajuste de maio de 2024 (R$ 18,90/39,90/55,90 → R$ 20,90/44,90/59,90).

## Transação de cobrança (ACID)

A função `processar_cobranca(fatura, aprovada)` grava a fatura e o status da conta **na mesma transação**:

- cobrança recusada → fatura `falhou` e conta `suspensa`;
- cobrança aprovada → fatura `paga` com data e conta volta a `ativa`;
- `SELECT … FOR UPDATE` trava a fatura, então duas cobranças simultâneas não se atropelam;
- repetir a chamada é seguro: uma fatura já paga devolve `ja_paga` e não é cobrada de novo.

## Arquivos

| Arquivo | Etapa |
| :--- | :--- |
| `gerar_dados.py` | Extract: gera `dados/planos.csv`, `historico_precos.csv`, `contas.csv` e `faturas.csv` (semente fixa, resultado reproduzível) |
| `docker-compose.yml` | PostgreSQL 15 no container `postgres-lab`; na primeira subida roda a pasta `init/` |
| `init/01_schema.sql` | Criação das tabelas, restrições e índices |
| `init/02_carga.sql` | Load: carga em massa com `\copy` (com tempo de cada tabela) |
| `init/03_funcoes.sql` | Status das contas canceladas e a função `processar_cobranca` |
| `demo.sql` | Demonstração de integridade, transação, ROLLBACK, idempotência e auditoria |
| `tema1.py` | Interface mínima para os outros módulos: `get_conta()` (plano, telas, qualidade) e `cobrar()` |
| `analise.R` | Transform + visualização: consultas SQL executadas no banco e 4 gráficos com ggplot2 |

## Como rodar

```bash
pip install numpy pandas
python gerar_dados.py          # gera dados/*.csv (500 mil faturas)
docker compose up -d           # sobe o Postgres, cria as tabelas, carrega os CSVs e cria a função de cobrança
docker exec -i postgres-lab psql -U admin -d lab_dados < demo.sql   # demonstração de integridade e ACID
Rscript analise.R              # consultas e gráficos (precisa de DBI, RPostgres, ggplot2, scales)
pip install psycopg2-binary && python tema1.py                      # exemplo de uso pelos outros módulos
```

Para recomeçar do zero: `docker compose down -v`.

## O que o `demo.sql` mostra

1. **Integridade:** seis comandos inválidos recusados pelo banco: fatura de conta inexistente (FK), segunda fatura no mesmo mês (UNIQUE), status `estornada` (CHECK), fatura paga sem data (`chk_paga_tem_data`), e-mail repetido (UNIQUE) e apagar um plano em uso (FK).
2. **Transação confirmada:** cobrança recusada deixa a fatura `falhou` e a conta `suspensa`, juntas.
3. **ROLLBACK:** um erro no meio da transação desfaz também os passos que já tinham dado certo.
4. **Idempotência:** o pagamento aprovado reativa a conta; repetir devolve `ja_paga`.
5. **Auditoria:** nenhuma conta suspensa sem fatura em aberto (resultado 0).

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

O plano da conta vira o `plan_tier` da telemetria do Tema 5 (`basic` = Padrão com anúncios, `hd` = Padrão, `4k` = Premium), que define a qualidade máxima de vídeo no player do CineLab. No `sistema/docker-compose.yml`, os serviços `t1-gerar`, `t1-postgres` e `t1-carga` usam os arquivos desta pasta.
