# Sistema completo · CineLab

Sobe todos os temas juntos com a interface gráfica CineLab.

## Como rodar

```bash
cd sistema
docker compose up --build
```

Na primeira vez leva alguns minutos (download das imagens e carga dos dados de exemplo). Depois, abra:

**http://localhost:3000**

Na tela de login, use **"Entrar com conta de demonstração"** ou crie uma conta.

Para parar: `Ctrl+C`. Para apagar os dados e recomeçar do zero: `docker compose down -v`.

## O que a interface mostra

| Parte da tela | Tema | De onde vem |
| :--- | :---: | :--- |
| Login, cadastro e sessão | 3 | `POST /auth/login` e `/auth/register` (Redis guarda sessão e tokens) |
| Plano da conta (Premium, Padrão, com anúncios) | 1 | Escolhido na tela; define a qualidade do vídeo e vai na telemetria |
| Destaque com detalhes, elenco, idiomas e temporadas | 4 | `GET /titulos/{slug}` (um documento só, sem JOIN) |
| Linhas por gênero, menu Séries/Filmes e busca | 4 | `GET /busca` (índice de texto e filtros) |
| Recomendados pra você | 2 | `GET /api/recomendar` (consulta Cypher no grafo) |
| Continuar assistindo e "Você parou em…" | 3 | `PUT/GET /playback` (hash e sorted set no Redis) |
| Clássicos em domínio público (filme completo) | 4 | 19 documentos com o campo `video`, importados no MongoDB pelo serviço `t4-filmes` |
| Player com bitrate, buffer e resolução | 5 | `POST /api/v1/telemetry` a cada 1 segundo; nos clássicos, medido no vídeo real |
| Status dos temas no rodapé | todos | Verde = no ar, vermelho = fora do ar |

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

A interface é servida por um nginx que também funciona como proxy. O navegador só conversa com `localhost:3000`, e o nginx repassa cada chamada para o tema certo:

| Caminho na interface | Vai para |
| :--- | :--- |
| `/api/tema2/...` | `t2-app:5000` |
| `/api/tema3/...` | `t3-api:8000` |
| `/api/tema4/...` | `t4-api:8000` |
| `/api/tema5/...` | `tema5-ingest:8091` |

Assim não foi preciso mudar o código de nenhum grupo para liberar acesso pelo navegador (CORS). Os serviços são construídos direto das pastas em `../apresentacoes/`, então qualquer atualização de um grupo já entra no sistema.

## Arquivos

```
sistema/
├── docker-compose.yml        todos os serviços dos temas + interface
├── filmes/                   filmes de domínio público (Wikimedia Commons) para o catálogo
├── tema1/carga.sh            carrega os CSVs do Tema 1 e cria a função de cobrança
└── interface/
    ├── Dockerfile            nginx
    ├── nginx.conf            proxy para cada tema
    └── public/
        ├── index.html
        ├── style.css
        └── app.js            chamadas às APIs de cada tema
```
