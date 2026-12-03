# Apresentações individuais

Cada pasta é o projeto de um grupo, do jeito que ele é apresentado: com `docker-compose.yml`, código, consultas e roteiro próprios. Cada uma roda sozinha.

| Tema | Pasta | Banco | Endereço principal |
| :---: | :--- | :--- | :--- |
| 1 | [`tema1-relacional-postgresql/`](tema1-relacional-postgresql/) | PostgreSQL | `localhost:5432` (análise em R) |
| 2 | [`tema2-grafos-neo4j/`](tema2-grafos-neo4j/) | Neo4j | http://localhost:5000 |
| 3 | [`tema3-chave-valor-redis/`](tema3-chave-valor-redis/) | Redis + PostgreSQL | http://localhost:8000/docs |
| 4 | [`tema4-documentos-mongodb/`](tema4-documentos-mongodb/) | MongoDB | http://localhost:8000/docs |
| 5 | [`tema5-series-temporais-influxdb/`](tema5-series-temporais-influxdb/) | InfluxDB + Grafana | http://localhost:3006 |

## Como rodar um tema

```bash
cd apresentacoes/<pasta-do-tema>
docker compose up --build
```

Observações:

- Os temas 3 e 4 usam a porta `8000`; para apresentar um depois do outro, pare o anterior com `docker compose down`. Para ver todos juntos, use a pasta [`../sistema/`](../sistema/).
- O tema 3 precisa do arquivo `.env`: rode `cp .env.example .env` na primeira vez.
- O tema 5 usa a rede Docker `streaming_net`: rode `docker network create streaming_net` uma vez antes.
