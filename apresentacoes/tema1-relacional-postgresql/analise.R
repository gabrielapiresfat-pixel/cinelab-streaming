library(DBI)
library(RPostgres)
library(ggplot2)
library(scales)

# Conexão ao banco no Docker
con <- dbConnect(
  RPostgres::Postgres(),
  dbname   = "lab_dados",
  host     = Sys.getenv("PG_HOST", "192.168.122.247"),
  port     = 5432,
  user     = "admin",
  password = "admin"
)

# ---- Transformação in-database: o PostgreSQL agrega, o R só recebe o resumo

# Q1. Faturamento mensal, assinantes ativos e ticket médio
q_mensal <- "
  SELECT competencia AS mes,
         ROUND(SUM(valor), 2)                            AS faturamento,
         COUNT(DISTINCT conta_id)                        AS assinantes,
         ROUND(SUM(valor) / COUNT(DISTINCT conta_id), 2) AS ticket_medio
  FROM faturas
  WHERE status = 'paga'
  GROUP BY competencia
  ORDER BY competencia;"

# Q2. Faturamento mensal por plano (JOIN com a tabela de planos)
q_plano <- "
  SELECT f.competencia AS mes, p.nome AS plano,
         ROUND(SUM(f.valor), 2) AS faturamento
  FROM faturas f
  JOIN planos p ON p.plano_id = f.plano_id
  WHERE f.status = 'paga'
  GROUP BY f.competencia, p.nome
  ORDER BY f.competencia, p.nome;"

# Q3. Inadimplência (faturas não pagas) por forma de pagamento
q_inad <- "
  SELECT forma_pagamento,
         COUNT(*) AS faturas,
         ROUND(100.0 * AVG((status <> 'paga')::INT), 2) AS pct_nao_paga,
         ROUND(SUM(valor) FILTER (WHERE status <> 'paga'), 2) AS valor_em_aberto
  FROM faturas
  GROUP BY forma_pagamento
  ORDER BY pct_nao_paga DESC;"

# Q4. Top 10 estados por faturamento (JOIN com contas)
q_uf <- "
  SELECT c.uf, COUNT(DISTINCT c.conta_id) AS contas,
         ROUND(SUM(f.valor), 2) AS faturamento
  FROM faturas f
  JOIN contas c ON c.conta_id = f.conta_id
  WHERE f.status = 'paga'
  GROUP BY c.uf
  ORDER BY faturamento DESC
  LIMIT 10;"

mensal <- dbGetQuery(con, q_mensal)
plano  <- dbGetQuery(con, q_plano)
inad   <- dbGetQuery(con, q_inad)
top_uf <- dbGetQuery(con, q_uf)
dbDisconnect(con)

print(mensal); print(inad); print(top_uf)

# ---- Visualização com ggplot2
reais <- label_dollar(prefix = "R$ ", big.mark = ".", decimal.mark = ",")
cor   <- "#B71C1C"
tema  <- theme_minimal(base_family = "Carlito") +
  theme(
    plot.title = element_text(size = 26, face = "bold"),
    plot.subtitle = element_text(size = 15),
    plot.title.position = "plot",
    plot.caption.position = "plot",
    plot.caption = element_text(face = "bold", size = 11,
                                margin = margin(15, 0, 0, 0, "pt")),
    axis.text = element_text(size = 12),
    legend.text = element_text(size = 12),
    legend.position = "top"
  )
fonte <- "Fonte: dados simulados (Python), agregados via SQL no PostgreSQL (Docker)"

# Figura 1: faturamento mensal
g1 <- ggplot(mensal, aes(x = mes, y = faturamento)) +
  geom_vline(xintercept = as.Date("2024-05-01"), linetype = "dashed", color = "grey50") +
  annotate("text", x = as.Date("2024-05-10"), y = min(mensal$faturamento),
           label = "Reajuste de preços (mai/2024)", hjust = 0, vjust = 0,
           family = "Carlito", size = 4.5, color = "grey30") +
  geom_line(color = cor, linewidth = 1) +
  geom_point(color = cor, size = 2) +
  scale_y_continuous(labels = reais) +
  scale_x_date(date_breaks = "3 months", date_labels = "%m/%Y") +
  labs(x = NULL, y = NULL, title = "Faturamento mensal",
       subtitle = "Receita das faturas pagas entre 2023 e 2025 (500.000 faturas no PostgreSQL)",
       caption = fonte) + tema
ggsave("faturamento_mensal.png", g1, height = 7, width = 12, dpi = 160, bg = "white")

# Figura 2: faturamento mensal por plano
g2 <- ggplot(plano, aes(x = mes, y = faturamento, color = plano)) +
  geom_line(linewidth = 1) +
  scale_y_continuous(labels = reais) +
  scale_x_date(date_breaks = "3 months", date_labels = "%m/%Y") +
  scale_color_manual(values = c("Padrão com anúncios" = "#EF9A9A", "Padrão" = "#E53935", "Premium" = "#7F0000")) +
  labs(x = NULL, y = NULL, color = NULL, title = "Faturamento mensal por plano",
       subtitle = "Receita das faturas pagas por plano", caption = fonte) + tema
ggsave("faturamento_por_plano.png", g2, height = 7, width = 12, dpi = 160, bg = "white")

# Figura 3: inadimplência por forma de pagamento
g3 <- ggplot(inad, aes(x = reorder(forma_pagamento, pct_nao_paga), y = pct_nao_paga)) +
  geom_col(fill = cor, width = 0.6) +
  geom_text(aes(label = paste0(format(pct_nao_paga, decimal.mark = ","), "%")),
            hjust = -0.15, family = "Carlito", size = 5) +
  coord_flip() +
  scale_y_continuous(expand = expansion(mult = c(0, 0.15))) +
  labs(x = NULL, y = "% de faturas não pagas", title = "Inadimplência por forma de pagamento",
       subtitle = "Faturas com status pendente ou falhou", caption = fonte) + tema
ggsave("inadimplencia.png", g3, height = 6, width = 11, dpi = 160, bg = "white")

# Figura 4: top 10 estados por faturamento
g4 <- ggplot(top_uf, aes(x = reorder(uf, faturamento), y = faturamento)) +
  geom_col(fill = cor, width = 0.6) +
  coord_flip() +
  scale_y_continuous(labels = reais) +
  labs(x = NULL, y = NULL, title = "Top 10 estados por faturamento",
       subtitle = "Receita das faturas pagas entre 2023 e 2025", caption = fonte) + tema
ggsave("top_estados.png", g4, height = 6, width = 11, dpi = 160, bg = "white")
