// Conteúdo da área "Como cada tema funciona" (aba Painéis).
// Cada tema: o que o grupo fez, o caminho dos dados por trás, o modelo, o código principal e como ficou na versão online.
window.TEMAS = [
  {
    id: 1,
    nome: "Assinaturas, Faturamento e Contas",
    banco: "Relacional · PostgreSQL",
    grupo: "Gabriela Christani Pires e Carolina Fernanda Rodrigues Rabello",
    pasta: "apresentacoes/tema1-relacional-postgresql",
    resumo: "Guarda quem é assinante, em qual plano está e quanto pagou mês a mês. É o dado financeiro do sistema, então precisa de integridade garantida pelo banco.",
    fez: [
      "Gerou em Python um histórico de <b>500.000 faturas de 44.869 contas</b> (jan/2023 a dez/2025), com regras de negócio: a base cresce com o tempo, o plano com anúncios cancela mais, 20% dos novos assinantes pagam metade na primeira fatura e o boleto falha mais que o Pix.",
      "Modelou 4 tabelas normalizadas com chaves primárias e estrangeiras, <code>CHECK</code>, <code>UNIQUE</code> e índices nas colunas mais consultadas.",
      "Fez a carga em massa com <code>\\copy</code> num PostgreSQL em Docker: as 500 mil faturas entram em cerca de 7 s, já validadas linha a linha.",
      "Analisou no próprio banco (R com DBI/RPostgres): o PostgreSQL agrega e o R só recebe o resumo e desenha 4 gráficos com ggplot2.",
      "Na versão 2, a conta ganhou status (<b>ativa, suspensa ou cancelada</b>), uma regra impede fatura paga sem data de pagamento e a função <code>processar_cobranca</code> grava a fatura e o status da conta na <b>mesma transação</b>, travando a fatura com <code>FOR UPDATE</code>.",
      "O <code>demo.sql</code> mostra tudo funcionando: 6 tentativas inválidas recusadas pelo banco, cobrança recusada suspendendo a conta, <code>ROLLBACK</code> desfazendo um erro no meio, pagamento repetido sem cobrar duas vezes e uma auditoria sem nenhuma inconsistência.",
    ],
    fluxo: [["gerar_dados.py", "gera os CSVs"], ["\\copy", "carga em massa"], ["PostgreSQL", "valida FK, CHECK e UNIQUE"], ["SQL", "GROUP BY e JOIN no banco"], ["R + ggplot2", "só desenha"]],
    porTras: "Cada fatura que entra é conferida pelo banco: a conta e o plano precisam existir (chave estrangeira), o status só pode ser paga, pendente ou falhou (CHECK), fatura paga precisa ter data de pagamento e cada conta só tem uma fatura por mês (UNIQUE). Nenhuma fatura órfã, duplicada ou inválida entra. Na cobrança, a fatura e o status da conta mudam juntos numa transação: se algo falhar no meio, nada é gravado, e duas cobranças ao mesmo tempo esperam uma pela outra por causa do FOR UPDATE. Na análise, as consultas rodam dentro do PostgreSQL e devolvem no máximo 36 linhas, então o R nunca carrega as 500 mil faturas na memória.",
    modelo: `planos (plano_id PK, nome UNIQUE, telas, qualidade, anuncios)
  │ 1:N
  ├── historico_precos (plano_id FK, vigencia_inicio, vigencia_fim, preco)
  │ 1:N
contas (conta_id PK, nome, email UNIQUE, uf, plano_id FK, data_cadastro, data_cancelamento,
        status: ativa | suspensa | cancelada)
  │ 1:N
faturas (fatura_id PK, conta_id FK, plano_id FK, competencia, valor, forma_pagamento, status, data_pagamento)
         UNIQUE (conta_id, competencia)  → uma fatura por conta por mês
         CHECK  paga ⇔ tem data_pagamento`,
    codigoTitulo: "Q1 · faturamento mensal, assinantes e ticket médio",
    codigo: `SELECT competencia AS mes,
       ROUND(SUM(valor), 2)                            AS faturamento,
       COUNT(DISTINCT conta_id)                        AS assinantes,
       ROUND(SUM(valor) / COUNT(DISTINCT conta_id), 2) AS ticket_medio
FROM faturas
WHERE status = 'paga'
GROUP BY competencia
ORDER BY competencia;`,
    docker: "Roda no PostgreSQL do contêiner <code>t1-postgres</code> com a base completa: 44.869 contas e 500 mil faturas, carregadas pelo <code>t1-carga</code>. Toda conta entra com a senha teste123 e vê suas faturas em <b>Minha conta</b>; trocar de plano atualiza a conta e a fatura do mês numa transação. As tabelas aparecem no Adminer (porta 8083).",
    online: "As mesmas tabelas estão no PostgreSQL do Supabase, com uma amostra de 1 a cada 15 contas. Cada conta da amostra pode entrar no site (senha teste123) e ver suas faturas em <b>Minha conta</b>. Trocar de plano atualiza a conta e a fatura do mês. O painel <b>Assinaturas e faturamento</b>, mais abaixo, roda as consultas Q1 a Q4 ao vivo.",
    numeros: async () => {
      const p = await rpc("t1_painel");
      return [["Contas", fmtN(p.contas)], ["Faturas", fmtN(p.faturas)], ["Faturamento pago", fmtR$(p.faturamento_total)]];
    },
  },
  {
    id: 2,
    nome: "Grafo de Recomendações",
    banco: "Grafos · Neo4j",
    grupo: "Diogo, Henrique Levanteze de Oliveira e Daniel Oliveira da Silva",
    pasta: "apresentacoes/tema2-grafos-neo4j",
    resumo: "Responde \"o que recomendar pra essa pessoa?\" olhando o que gente parecida assistiu. Relacionamento é o próprio dado, não um JOIN calculado na hora.",
    fez: [
      "Montou um grafo com <b>1.000 usuários, 80 títulos, 12 diretores, 50 atores e 8 gêneros</b>, ligados por cerca de 12 mil arestas de visualização (com a nota dada).",
      "Criou restrições de unicidade em cada tipo de nó, o equivalente à chave primária do relacional.",
      "Escreveu as consultas em Cypher: recomendação colaborativa, \"quem assistiu X também assistiu Y\", afinidade por diretor e caminho mais curto entre dois atores (<code>shortestPath</code>).",
      "Fez uma aplicação em Flask que mostra a consulta e o tempo em milissegundos, e comparou com a mesma recomendação em SQL (três auto-JOINs).",
    ],
    fluxo: [["Usuário", "ponto de partida"], ["ASSISTIU", "títulos que ele viu"], ["ASSISTIU (volta)", "quem mais viu esses títulos"], ["ASSISTIU", "o que essas pessoas viram"], ["Contagem", "ordena por pessoas em comum"]],
    porTras: "No Neo4j cada nó guarda ponteiros diretos para os vizinhos (index-free adjacency). A recomendação anda pelas arestas: eu → o que vi → quem também viu → o que mais essas pessoas viram. O custo depende de quantos vizinhos são visitados, não do tamanho do banco. No SQL, cada salto vira um JOIN; com caminhos mais longos (como entre dois atores) o SQL precisaria de CTE recursiva, e no Cypher é uma linha.",
    modelo: `(:Usuario {id, nome})  -[:ASSISTIU {nota}]->  (:Titulo {id, nome, tipo, ano})
(:Diretor {nome})      -[:DIRIGIU]->            (:Titulo)
(:Ator {nome})         -[:ATUOU_EM]->           (:Titulo)
(:Titulo)              -[:PERTENCE_A]->         (:Genero {nome})`,
    codigoTitulo: "Recomendação \"quem assistiu o que eu assisti também assistiu\"",
    codigo: `MATCH (u:Usuario {id: $id})-[:ASSISTIU]->(:Titulo)<-[:ASSISTIU]-(o:Usuario)-[:ASSISTIU]->(rec:Titulo)
WHERE o <> u AND NOT (u)-[:ASSISTIU]->(rec)
RETURN rec.nome AS titulo, count(DISTINCT o) AS usuarios_em_comum
ORDER BY usuarios_em_comum DESC
LIMIT 10;`,
    docker: "O grafo vem do Neo4j do contêiner <code>t2-neo4j</code>, lido com Cypher pelo gateway: os mesmos usuários, títulos e arestas ASSISTIU do <code>seed.py</code> do grupo. A recomendação percorre essas arestas, e o grafo desenhado pode ser visto no Neo4j Browser (porta 7474).",
    online: "O grafo é gerado pelo mesmo <code>seed.py</code> do grupo (mesma semente, mesmos usuários e arestas). A linha <b>Recomendados pra você</b> faz o mesmo percurso da consulta Cypher, só que no navegador, e mostra quantas arestas percorreu e em quanto tempo. Os 80 títulos do grafo também estão no catálogo do Tema 4, com o mesmo identificador.",
    numeros: async () => {
      const nos = GRAFO ? 1000 + GRAFO.titulos.length + 12 + 50 + 8 : 0;
      return [["Nós no grafo", fmtN(nos)], ["Arestas ASSISTIU", fmtN(GRAFO ? GRAFO.views.length : 0)], ["Perfis para testar", fmtN(GRAFO ? GRAFO.usuarios.length : 0)]];
    },
  },
  {
    id: 3,
    nome: "Sessões, Tokens e Cache",
    banco: "Chave-valor · Redis",
    grupo: "Isadora Barbosa de Mato Leite Pereira, Caroline Juliana Silva de Araújo e Giovanna de França Guilherme",
    pasta: "apresentacoes/tema3-chave-valor-redis",
    resumo: "Cuida do que precisa ser muito rápido e tem prazo de validade: quem está logado, os tokens de acesso, onde a pessoa parou no filme e o cache dos conteúdos.",
    fez: [
      "Fez uma API em FastAPI com cadastro e login. O PostgreSQL guarda os dados permanentes (usuários e conteúdos) e a senha é guardada com hash.",
      "Guardou sessões e tokens no Redis com tempo de expiração: <b>access token de 15 min</b>, <b>refresh token de 7 dias</b> e sessão de 7 dias.",
      "Implementou \"continuar assistindo\" com um hash por conteúdo (posição e último acesso) e um sorted set ordenado pelo horário.",
      "Colocou cache-aside de 60 s na consulta de conteúdos e limite de <b>20 requisições por minuto</b> por usuário com <code>INCR</code> + <code>EXPIRE</code>.",
    ],
    fluxo: [["Login", "confere a senha no PostgreSQL"], ["session:{id}", "SETEX 7 dias"], ["access / refresh", "tokens com TTL"], ["Cada requisição", "access → sessão → usuário"], ["progress / continue", "HSET + ZADD"]],
    porTras: "O Redis guarda tudo na memória, por chave, e apaga sozinho o que expira (TTL). Por isso uma sessão vencida simplesmente some, sem precisar de rotina de limpeza. Cada requisição protegida faz duas leituras por chave (token → sessão → usuário), em microssegundos. O sorted set <code>continue:{user}</code> já devolve os conteúdos na ordem do último acesso, e o contador de rate limit zera sozinho quando a janela de 60 s expira.",
    modelo: `session:{id}               String  TTL 7 dias   → user_id
user_sessions:{user}       Set                  → sessões do usuário
access:{token}             String  TTL 15 min   → session_id
refresh:{token}            String  TTL 7 dias   → session_id
progress:{user}:{content}  Hash                 → position, last_access
continue:{user}            Sorted Set           → content_id ordenado pelo horário
cache:content:{id}         String  TTL 60 s     → conteúdo (cache-aside)
rate:{user}                Contador TTL 60 s    → INCR, limite 20`,
    codigoTitulo: "O que acontece no Redis ao dar play e salvar a posição",
    codigo: `HSET  progress:42:dp-nosferatu-1922  position 1830  last_access "2026-12-03T14:30:00Z"
ZADD  continue:42  1764772200  dp-nosferatu-1922
# "Continuar assistindo": os 10 mais recentes
ZREVRANGE continue:42 0 9
# Rate limit: conta e expira em 60 s
INCR   rate:42
EXPIRE rate:42 60 NX`,
    docker: "Login, sessão, tokens e progresso passam pela API do grupo (<code>t3-api</code>), que grava no Redis do contêiner <code>t3-redis</code>. O laboratório acima lê as chaves reais do Redis com o TTL correndo, e elas também aparecem no Redis Commander (porta 8082).",
    online: "No Supabase as chaves viraram tabelas com coluna de expiração (<code>t3_sessoes</code>, <code>t3_tokens</code>, <code>t3_progresso</code>), mantendo as mesmas regras: access de 15 min renovado pelo refresh de 7 dias, senha com bcrypt e \"continuar assistindo\" ordenado pelo último acesso. O site entra, renova o token sozinho quando vence e lembra onde você parou em cada filme.",
    numeros: async () => [["Access token", "15 min"], ["Refresh token", "7 dias"], ["Sua sessão", auth ? String(auth.session_id).slice(0, 8) + "…" : "-"]],
  },
  {
    id: 4,
    nome: "Catálogo de Mídia e Metadados",
    banco: "Documentos · MongoDB",
    grupo: "Felipe de Farias Bonilha, Thiago de Lima Romariz Duarte, João Victor Casarino Briega e Murilo Moraes Ferrari",
    pasta: "apresentacoes/tema4-documentos-mongodb",
    resumo: "Guarda o catálogo: cada título é um documento JSON com tudo que a tela de detalhes precisa, e cada tipo de título pode ter campos diferentes.",
    fez: [
      "Gerou <b>5.000 títulos</b> (filmes, séries e documentários) com metadados que variam de um para outro.",
      "Modelou <b>um documento por título</b>, com elenco, gêneros, idiomas, legendas e temporadas/episódios embutidos, e uma ficha técnica diferente para cada tipo.",
      "Validou com <code>$jsonSchema</code> só o núcleo obrigatório (slug, título, tipo, ano, gêneros, sinopse) e deixou o resto livre, sem quebrar documentos antigos.",
      "Criou índices: único no slug, de texto com pesos (busca em português), multikey nos arrays, composto, parcial e esparso. Comparou consulta com e sem índice (IXSCAN × COLLSCAN).",
    ],
    fluxo: [["GET /titulos/{slug}", "abrir os detalhes"], ["Índice único", "acha o documento"], ["1 leitura", "elenco, idiomas e episódios juntos"], ["GET /busca", "índice de texto + filtros"], ["PATCH", "novo campo sem migração"]],
    porTras: "No relacional, a tela de detalhes de uma série precisaria de cerca de 6 JOINs (elenco, pessoas, gêneros, idiomas, temporadas, episódios). Aqui ela é uma única leitura pelo índice do slug, porque tudo que é lido junto mora no mesmo documento. O que cresce sem limite (avaliações de usuários, histórico) fica fora, em outros bancos. O esquema flexível deixa adicionar campos novos em só alguns documentos, sem migração.",
    modelo: null,
    codigoTitulo: "Documento do título em destaque (como está no catálogo)",
    codigo: null,
    docker: "O catálogo vem do MongoDB do contêiner <code>t4-mongo</code>: os documentos gerados pelo <code>seed.py</code> do grupo, os 80 títulos do grafo e os 19 filmes de domínio público, os únicos com o campo <code>video</code>. As consultas do laboratório rodam no MongoDB com <code>explain</code>, e a coleção aparece no Mongo Express (porta 8081).",
    online: "O catálogo do site tem 1.500 documentos gerados pelo mesmo <code>seed.py</code> do grupo, os 80 títulos do grafo do Tema 2 e <b>19 filmes de domínio público</b>. Esses filmes ganharam um campo novo, <code>video</code>, com o link do arquivo no Wikimedia Commons, e só eles têm esse campo. É o esquema flexível na prática: os outros documentos não mudaram.",
    numeros: async () => [["Documentos no catálogo", fmtN(CATALOGO.length)], ["Com campo video", fmtN(CATALOGO.filter((d) => d.video).length)], ["Séries com episódios embutidos", fmtN(CATALOGO.filter((d) => d.temporadas).length)]],
  },
  {
    id: 5,
    nome: "Telemetria de Reprodução",
    banco: "Séries temporais · InfluxDB",
    grupo: "Ezequiel da Silva, Samuel e Ryan Henrique Bezerra da Silva",
    pasta: "apresentacoes/tema5-series-temporais-influxdb",
    resumo: "Recebe, a cada segundo, como está a qualidade do vídeo de cada pessoa assistindo (bitrate, buffer, travamentos) e guarda isso como série no tempo.",
    fez: [
      "Fez uma API de ingestão que recebe a telemetria do player a cada 1 s (e nos eventos de travamento) e grava em lote no InfluxDB.",
      "Criou duas políticas de retenção: <b>raw_7d</b> (dados brutos de 1 s por 7 dias) e <b>agg_1y</b> (agregados por 1 ano).",
      "Criou a continuous query <code>cq_stream_1m</code>, que resume cada minuto: bitrate médio, buffer mínimo, latência p95, travamentos e quedas.",
      "Fez endpoints de sessão ao vivo, histórico, agregados e alertas de gargalo por CDN/rede, um painel no Grafana, um simulador de players e um benchmark de compressão com 100 mil pontos.",
    ],
    fluxo: [["Player", "POST a cada 1 s"], ["API de ingestão", "fila e envio em lote"], ["raw_7d", "pontos de 1 s · 7 dias"], ["cq_stream_1m", "resume por minuto"], ["agg_1y + Grafana", "histórico e painéis"]],
    porTras: "Cada ponto vira uma linha do line protocol: o nome da medição, as tags (texto indexado, usado para filtrar e agrupar) e os campos (os números medidos), mais o horário em nanossegundos. O InfluxDB guarda os pontos ordenados pelo tempo e comprime muito bem (formato TSM). Dado bruto de 1 s ocupa muito espaço, então ele só fica 7 dias; a continuous query resume cada minuto e guarda o resumo por um ano.",
    modelo: `stream_metrics  (measurement)
  tags:   session_id, user_id, media_id, plan_tier, device,
          network, cdn_node, resolution, status
  fields: bitrate_kbps, buffer_health_s, rebuffer_ms,
          dropped_frames, latency_ms, is_buffer_event, is_drop_event
  time:   nanossegundos`,
    codigoTitulo: "Um ponto gravado (line protocol) e a agregação por minuto",
    codigo: `stream_metrics,session_id=9f2c…,media_id=dp-nosferatu-1922,plan_tier=4k,resolution=480p,status=playing bitrate_kbps=1180.00,buffer_health_s=21.40,rebuffer_ms=0i,dropped_frames=0i,latency_ms=24.00 1764772200000000000

CREATE CONTINUOUS QUERY "cq_stream_1m" ON "stream_telemetry" BEGIN
  SELECT mean("bitrate_kbps"), min("buffer_health_s"), percentile("latency_ms", 95)
  INTO "agg_1y"."stream_metrics_1m" FROM "raw_7d"."stream_metrics"
  GROUP BY time(1m), "cdn_node", "network", "resolution"
END;`,
    docker: "O player manda um ponto por segundo para a API de ingestão do grupo (<code>tema5-ingest</code>), que grava no InfluxDB com retenção <code>raw_7d</code> e resumo por minuto (<code>cq_stream_1m</code>). O painel Telemetria de reprodução lê o InfluxDB com InfluxQL, e o Grafana (porta 3006) mostra os mesmos dados ao vivo.",
    online: "No site, o player dos filmes de domínio público mede a qualidade real do vídeo no seu navegador (buffer à frente, resolução, quadros perdidos e travamentos) e manda um ponto por segundo. Na versão online os pontos vão para uma tabela de série temporal no Supabase, com retenção de 7 dias, e o painel <b>Telemetria de reprodução</b>, logo abaixo, agrega por minuto e por plano.",
    numeros: async () => {
      const r = await rpc("t5_resumo");
      return [["Pontos na última hora", fmtN(r.eventos_1h)], ["Assistindo agora", fmtN(r.sessoes_ativas)], ["Retenção", "7 dias"]];
    },
  },
];
