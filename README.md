# CineLab · Plataforma de Streaming de Vídeo (Sistema 2)

Projeto do Seminário Final (P2) de **Laboratório de Banco de Dados** · Prof. Eduardo Freitas · FATEC Campinas

Uma plataforma de streaming no estilo dos serviços de vídeo por assinatura, em que **cada parte do sistema usa o tipo de banco de dados mais adequado** para o seu problema (persistência poliglota). Cada grupo desenvolveu um tema e todos se integram numa única interface.

### ▶ [Abrir a versão online](https://gabrielapiresfat-pixel.github.io/cinelab-streaming/)

Senha de teste para todas as contas: `teste123` (ex.: `demo@cinelab.com`). O catálogo inclui 19 filmes completos em domínio público, e a aba **Painéis** explica como cada tema funciona por trás.

![Tela inicial do CineLab](docs/telas/inicio.png)

## Estrutura do repositório

O repositório é dividido em duas partes:

```
.
├── apresentacoes/   ← projeto individual de cada grupo, para a apresentação de cada tema
│   ├── tema1-relacional-postgresql/
│   ├── tema2-grafos-neo4j/
│   ├── tema3-chave-valor-redis/
│   ├── tema4-documentos-mongodb/
│   └── tema5-series-temporais-influxdb/
├── sistema/         ← sistema completo: todos os temas juntos + interface CineLab
│   ├── docker-compose.yml
│   └── interface/
├── online/          ← banco da versão online (Supabase) e explicação
└── docs/            ← site da versão online (GitHub Pages) e imagens
```

| Parte | Para que serve | Como usar |
| :--- | :--- | :--- |
| [`apresentacoes/`](apresentacoes/) | Cada tema sozinho, do jeito que o grupo apresenta | `docker compose up --build` dentro da pasta do tema |
| [`sistema/`](sistema/) | Tudo integrado, com os 5 bancos reais e a interface | `docker compose up --build` dentro de `sistema/` e abrir http://localhost:3000 |
| [`online/`](online/) + [`docs/`](docs/) | Versão publicada, para abrir direto no navegador | [gabrielapiresfat-pixel.github.io/cinelab-streaming](https://gabrielapiresfat-pixel.github.io/cinelab-streaming/) |

## Temas

| Tema | Responsabilidade no sistema | Banco | Tecnologias |
| :---: | :--- | :--- | :--- |
| 1 | Assinaturas, faturamento e contas | Relacional | PostgreSQL |
| 2 | Recomendações ("quem assistiu X também assistiu Y") | Grafos | Neo4j, Flask |
| 3 | Login, sessões, tokens, progresso e cache | Chave-valor | Redis, PostgreSQL, FastAPI |
| 4 | Catálogo de mídia e metadados | Documentos | MongoDB, FastAPI |
| 5 | Telemetria de reprodução (bitrate, buffer, travamentos) | Séries temporais | InfluxDB, Grafana |

## Como os temas se conectam

```
                     ┌──────────────────────────────┐
                     │   Interface CineLab (:3000)   │
                     └──────────────┬───────────────┘
      ┌───────────────┬─────────────┼───────────────┬────────────────┐
      ▼               ▼             ▼               ▼                ▼
  Tema 1          Tema 2         Tema 3          Tema 4           Tema 5
  plano da     recomendações   login, sessão,   catálogo e      telemetria do
  conta          (Neo4j)       progresso        detalhes        player a cada 1 s
 (PostgreSQL)                   (Redis)        (MongoDB)       (InfluxDB/Grafana)
```

Identificadores combinados entre os grupos:

- `user_id` e `session_id`: gerados no login (Tema 3) e enviados na telemetria (Tema 5);
- `media_id`: o `slug` do título no catálogo (Tema 4), usado no progresso (Tema 3) e na telemetria (Tema 5);
- `plan_tier`: plano da conta (Tema 1), usado para cruzar qualidade de vídeo por plano (Tema 5).

## Requisitos

- [Docker Desktop](https://www.docker.com/products/docker-desktop/) (Windows/Mac) ou Docker Engine + Compose (Linux)
- Cerca de 4 GB de RAM livres para subir o sistema completo

## Equipe

| Tema | Integrantes |
| :---: | :--- |
| 1 | Gabriela Christani Pires e Carolina Fernanda Rodrigues Rabello |
| 2 | Diogo, Henrique Levanteze de Oliveira e Daniel Oliveira da Silva |
| 3 | Isadora Barbosa de Mato Leite Pereira, Caroline Juliana Silva de Araújo e Giovanna de França Guilherme |
| 4 | Felipe de Farias Bonilha, Thiago de Lima Romariz Duarte, João Victor Casarino Briega e Murilo Moraes Ferrari |
| 5 | Ezequiel da Silva, Samuel e Ryan Henrique Bezerra da Silva |
