# Catálogo de Mídia e Metadados — MongoDB (Banco Orientado a Documentos)

Sistema 2 (Streaming) · Tema 4 · Laboratório de Banco de Dados

## Como rodar

```bash
docker compose up --build            # sobe mongo, popula 5.000 títulos e inicia a API
docker compose --profile ui up -d mongo-express   # (opcional) interface web em http://localhost:8081
```

- API / Swagger: http://localhost:8000/docs
- Mongo: `mongodb://localhost:27017`, banco `streaming`, coleção `titulos`
- Recomeçar do zero (recria schema e índices): `docker compose down -v`

> Os scripts de `mongo-init/` só rodam na **primeira** criação do volume. Se mudar o schema/índices, use `down -v`.

## Estrutura

```
docker-compose.yml
mongo-init/01-schema-e-indices.js   validação $jsonSchema + todos os índices
api/app/seed.py                     gera 5.000 títulos com metadados variáveis
api/app/main.py                     API FastAPI de demonstração
queries/demo.js                     roteiro de consultas para o mongosh
```

## Modelagem (decisões para defender na apresentação)

**Um documento por título**, com tudo que a tela de detalhes precisa embutido:

| Dado | Relacional (normalizado) | Aqui (documento) |
|---|---|---|
| Elenco | tabela `elenco` + `pessoa` (N:N) | array `elenco[]` embutido |
| Gêneros | `genero` + `titulo_genero` (N:N) | array `generos[]` |
| Idiomas de áudio / legendas | 2 tabelas de associação | arrays `idiomas_audio[]`, `legendas[]` |
| Temporadas e episódios | `temporada` → `episodio` | `temporadas[].episodios[]` aninhado |
| Ficha técnica | colunas NULL ou EAV | objeto `ficha_tecnica` diferente por tipo |

Exibir os detalhes de uma série no modelo relacional exige ~6 JOINs; aqui é **1 leitura por índice único (`slug`)**.

**Quando embutir e quando referenciar:** embutimos o que é lido junto e cresce de forma limitada (elenco, episódios). Dados com crescimento ilimitado ou acesso independente (ex.: avaliações individuais de usuários, histórico de exibição) NÃO ficam no documento do título — pertencem a outras coleções/bancos (e a outros grupos). O limite de 16 MB por documento é o argumento técnico.

## Esquema flexível, mas com guarda-corpo

`$jsonSchema` exige só o núcleo (`slug, titulo, tipo, ano, generos, sinopse`) e valida tipos/enums. O restante é livre
(`ficha_tecnica`, `premios`, `trailer`, `acessibilidade`…). Com `validationLevel: "moderate"` documentos antigos nunca quebram.

## Índices

| Índice | Tipo | Serve para |
|---|---|---|
| `uq_slug` | único | detalhe do título |
| `txt_catalogo` | texto (pesos 10/5/5/1, português) | busca por título, elenco, direção, sinopse com relevância |
| `idx_generos`, `idx_idiomas_audio`, `idx_legendas` | multikey | filtros em arrays |
| `idx_tipo_genero_ano` | composto (Equality→Sort/Range) | telas "Filmes de Drama recentes" |
| `idx_tipo_nota` | composto | ranking por nota |
| `idx_destaque_parcial` | parcial | só docs com `destaque: true` (índice minúsculo) |
| `idx_audiodescricao` | esparso | campo adicionado depois, só em alguns docs |

## Roteiro da apresentação (≈10 min)

1. **Subir tudo** com `docker compose up` e mostrar `GET /saude` (5.000 docs).
2. **Um documento JSON** de série no mongo-express ou `GET /titulos/{slug}`: mostrar o aninhamento e comparar com os JOINs.
3. **Heterogeneidade:** `GET /estatisticas/campos` — campos presentes em quantidades diferentes de documentos.
4. **Busca textual:** `GET /busca?q=detetive investigar` (relevância) e `GET /busca?genero=Drama&tipo=filme&ano_min=2015&legenda=es`.
5. **Índices:** `GET /explain/busca?sem_indice=true` vs `false` — compare `documentos_examinados` e `tempo_ms` (COLLSCAN × IXSCAN).
6. **Evolução de schema:** `PATCH /titulos/{slug}/metadados` com `{"acessibilidade":{"audiodescricao":true,"libras":true}}` — sem migração, demais docs intactos.
7. **Validação:** `POST /titulos` com `{"slug":"x","titulo":"y","tipo":"novela"}` → erro 422 do `$jsonSchema`.
8. **mongosh:** `docker exec -i catalogo-mongo mongosh streaming < queries/demo.js`.

## Limitações honestas (bom citar no relatório)

- Busca textual nativa do MongoDB é boa, mas não tem tolerância a erros de digitação; em produção usaria Atlas Search / Elasticsearch.
- Um índice de texto por coleção; mudar os campos exige recriar o índice.
- Dados fictícios gerados com semente fixa (`random.seed(42)`) para resultados reprodutíveis.
