# Sistema completo · CineLab

Sobe todos os temas juntos com a interface gráfica CineLab.

## Como rodar

```bash
cd sistema
docker compose up --build
```

Na primeira vez leva alguns minutos (download das imagens e carga dos dados de exemplo). Depois, abra:

**http://localhost:3000**

A interface é **a mesma do site** (visual, categorias, capas, painéis e laboratórios), mas aqui cada parte usa o banco de verdade do seu tema. Na tela de login, clique numa das contas de teste ou digite o e-mail de qualquer uma das 44.869 contas do Tema 1 com a senha **teste123**. Também dá para criar uma conta nova.

Para parar: `Ctrl+C`. Para apagar os dados e recomeçar do zero: `docker compose down -v`.

## O que a interface mostra e de onde vem

| Parte da tela | Tema | Banco de verdade |
| :--- | :---: | :--- |
| Login, cadastro, sessão e tokens | 3 | API do grupo (`t3-api`) → **Redis** (`session:*`, `access:*`, `refresh:*` com TTL) |
| Minha conta, faturas e troca de plano | 1 | **PostgreSQL** com a base completa (500 mil faturas); troca de plano numa transação |
| Catálogo, categorias, busca e detalhes | 4 | **MongoDB** (`streaming.titulos`): acervo do grupo + 80 títulos do grafo + 19 clássicos com `video` |
| Recomendados pra você | 2 | **Neo4j**: usuários, títulos e arestas `ASSISTIU` lidos com Cypher |
| Continuar assistindo e "Você parou em…" | 3 | API do grupo → **Redis** (hash `progress:*` e sorted set `continue:*`) |
| Player com bitrate, buffer e travamentos | 5 | API de ingestão do grupo (`tema5-ingest`) → **InfluxDB** (`raw_7d`, `cq_stream_1m`) |
| Painéis: Assinaturas e faturamento | 1 | Consultas Q1 a Q4 rodando no PostgreSQL |
| Painéis: Telemetria de reprodução | 5 | InfluxQL no InfluxDB, agregado por minuto e por plano |
| Painéis: laboratório de cada tema | todos | SQL com `EXPLAIN` e testes de integridade (1), grafo desenhado (2), chaves reais do Redis com TTL (3), consultas no MongoDB com `explain` (4), pontos do InfluxDB (5) |
| Status dos temas e atalhos no rodapé | todos | Verde = no ar; links para Adminer, Neo4j Browser, Redis Commander, Mongo Express e Grafana |

Se um tema estiver fora do ar, a interface continua funcionando e só aquela parte fica indisponível.

## Endereços

| Serviço | Endereço |
| :--- | :--- |
| Interface CineLab | http://localhost:3000 |
| Tema 1 · PostgreSQL (500 mil faturas) | `localhost:5432` · Adminer em http://localhost:8083 |
| Tema 2 · app do grafo | http://localhost:5000 |
| Tema 2 · Neo4j Browser | http://localhost:7474 (neo4j / senha12345) |
| Tema 3 · API (Swagger) | http://localhost:8003/docs |
| Tema 3 · Redis Commander | http://localhost:8082 |
| Tema 4 · API (Swagger) | http://localhost:8004/docs |
| Tema 4 · Mongo Express | http://localhost:8081 |
| Tema 5 · API de ingestão | http://localhost:8091/health |
| Tema 5 · Grafana | http://localhost:3006 |

## Ver cada banco funcionando (roteiro para a apresentação)

Com o sistema no ar, cada tema tem uma ferramenta visual do próprio banco:

| Tema | Abra | O que mostrar |
| :---: | :--- | :--- |
| 1 | **Adminer** · http://localhost:8083 (sistema PostgreSQL, servidor `t1-postgres`, usuário `admin`, senha `admin`, base `lab_dados`) | As 4 tabelas e as chaves estrangeiras. Em "Comando SQL", rode a Q1 do relatório e depois tente inserir uma fatura repetida no mesmo mês para ver o `UNIQUE` recusar. Para a demonstração completa de integridade e ACID: `docker compose exec t1-postgres psql -U admin -d lab_dados -f /demo.sql`. |
| 2 | **Neo4j Browser** · http://localhost:7474 (`neo4j` / `senha12345`) | O grafo desenhado: cole as consultas de `../apresentacoes/tema2-grafos-neo4j/consultas.cypher`. A 1 mostra o modelo, a 2 um título com tudo ligado, a 5 o caminho entre dois atores e a 8 o `PROFILE`. |
| 3 | **Redis Commander** · http://localhost:8082 | Entre no CineLab, dê play em um clássico e veja aparecerem `session:*`, `access:*`, `refresh:*` (com TTL), `progress:*` e `continue:*`. |
| 3 | **Swagger do Tema 3** · http://localhost:8003/docs | Login, renovação de token e progresso direto pela API. |
| 4 | **Mongo Express** · http://localhost:8081 | Banco `streaming`, coleção `titulos`: um documento de série com temporadas embutidas e um clássico com o campo `video`. Na aba de índices, os índices do grupo. |
| 4 | **Swagger do Tema 4** · http://localhost:8004/docs | `GET /busca`, `GET /explain/busca` (IXSCAN × COLLSCAN) e `GET /estatisticas/campos`. |
| 5 | **Grafana** · http://localhost:3006 | Dê play em um clássico no CineLab e acompanhe o painel do Tema 5 mudando a cada segundo. |
| 5 | **API do Tema 5** · http://localhost:8091/api/v1/telemetry/overview | As sessões assistindo agora, em JSON. |

A interface do CineLab também tem esses atalhos no rodapé.

## Como a interface fala com os temas

O site online chama funções do Supabase (`/rest/v1/rpc/<função>`). Na versão Docker, a interface faz **as mesmas chamadas**, mas para o serviço `gateway`, que responde usando os cinco bancos: assim o código da interface é um só (pasta `docs/`) e muda só o arquivo de configuração (`interface/config.docker.js`).

```
navegador → interface (nginx :3000) → /api/gateway → gateway
                                                     ├── PostgreSQL  (t1-postgres)    contas, faturas, painel, laboratório SQL
                                                     ├── Neo4j       (t2-neo4j)       grafo com Cypher
                                                     ├── API Tema 3  (t3-api) → Redis login, tokens, progresso
                                                     ├── Redis       (t3-redis)       chaves e TTL no laboratório
                                                     ├── MongoDB     (t4-mongo)       catálogo e consultas com explain
                                                     ├── API Tema 5  (tema5-ingest)   grava a telemetria no InfluxDB
                                                     └── InfluxDB    (tema5-influxdb) painel e pontos com InfluxQL
```

O login usa a API do Tema 3 de verdade. Na primeira vez que uma conta do Tema 1 entra com a senha de teste, o gateway cria o usuário no Tema 3 e liga os dois pela tabela `vinculo_usuario` (no PostgreSQL do Tema 1).

As APIs de cada grupo continuam acessíveis pelo mesmo endereço, para demonstração:

| Caminho na interface | Vai para |
| :--- | :--- |
| `/api/gateway/...` | `gateway:8000` |
| `/api/tema2/...` | `t2-app:5000` |
| `/api/tema3/...` | `t3-api:8000` |
| `/api/tema4/...` | `t4-api:8000` |
| `/api/tema5/...` | `tema5-ingest:8091` |

Os serviços são construídos direto das pastas em `../apresentacoes/`, então qualquer atualização de um grupo já entra no sistema.

## Arquivos

```
sistema/
├── docker-compose.yml        todos os serviços dos temas + gateway + interface
├── filmes/                   clássicos de domínio público e títulos do grafo, importados no MongoDB
├── tema1/carga.sh            carrega os CSVs do Tema 1 e cria a função de cobrança
├── gateway/                  responde as chamadas da interface usando os cinco bancos (FastAPI)
│   ├── main.py
│   ├── requirements.txt
│   └── Dockerfile
└── interface/
    ├── Dockerfile            nginx com os arquivos de ../docs (a mesma interface do site)
    ├── config.docker.js      aponta a interface para o gateway
    └── nginx.conf            proxy para o gateway e para as APIs de cada tema
```
