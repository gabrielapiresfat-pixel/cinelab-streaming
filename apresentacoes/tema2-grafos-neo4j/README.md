# Grafo de Recomendações (Neo4j) — Plataforma de Streaming, Grupo 2

## Passo a passo no Windows
1. Instale o **Docker Desktop** (docker.com) e abra-o (espere o ícone ficar verde). Reinicie o PC se ele pedir.
2. Extraia este .zip, abra a pasta, clique na barra de endereço, digite `powershell` e Enter.
3. Rode: `docker compose up --build`
4. Espere aparecer `Carga concluída: 1000 usuários, 80 títulos...` (1 a 3 min na primeira vez).
5. Abra:
   - **http://localhost:5000** — a aplicação (use esta na apresentação)
   - **http://localhost:7474** — Neo4j Browser (login `neo4j` / `senha12345`; em "Connect URL" deixe `neo4j://localhost:7687`). Cole as consultas de `consultas.cypher`.
6. Para parar: `Ctrl+C`. Para apagar tudo e recomeçar: `docker compose down -v`.

Se der erro de porta ocupada, feche o programa que usa 7474/7687/5000 ou mude a porta à esquerda dos `:` no `docker-compose.yml`.

## O que tem aqui
- `docker-compose.yml`: dois containers, **neo4j** (banco) e **app** (Flask em Python). Importante: no Sistema 2 inteiro, o professor pediu a aplicação também em container.
- `app/seed.py`: gera dados fictícios (1000 usuários, 80 títulos, 12 diretores, 50 atores, 8 gêneros, ~12 mil visualizações) e carrega no grafo.
- `app/app.py`: a interface web e as consultas Cypher.
- `consultas.cypher`: consultas para mostrar no Neo4j Browser.

## Modelo do grafo
Nós: `Usuario`, `Titulo`, `Ator`, `Diretor`, `Genero`
Arestas: `(Usuario)-[:ASSISTIU {nota}]->(Titulo)`, `(Diretor)-[:DIRIGIU]->(Titulo)`, `(Ator)-[:ATUOU_EM]->(Titulo)`, `(Titulo)-[:PERTENCE_A]->(Genero)`
Restrições de unicidade em `id`/`nome` de cada tipo de nó (equivalente à PK no relacional).

## Roteiro de apresentação (~10 min)
1. **(1 min) O que é grafo**: nós + arestas guardadas como ponteiros; o relacionamento é um dado de primeira classe, não um JOIN calculado na hora.
2. **(2 min) Modelo**: no Neo4j Browser rode a consulta 1 e a 2 de `consultas.cypher` (desenho do esquema e de um título com tudo ligado).
3. **(3 min) Recomendação ao vivo** em localhost:5000: escolha um usuário, clique "Recomendar", mostre o Cypher e o tempo em ms. Explique a leitura do padrão: *eu → o que vi → quem também viu → o que mais viu*.
4. **(1 min) "Quem assistiu X também assistiu Y"**.
5. **(1 min) Caminho entre atores** (shortestPath) e a consulta 5 no Browser para ver o caminho desenhado.
6. **(2 min) Por que grafo > JOIN**: ver abaixo, mais o `PROFILE` (consulta 8).

## Grafo vs. relacional (a justificativa pedida pelo professor)
Mesma recomendação em SQL:
```sql
SELECT r.titulo_id, COUNT(DISTINCT o.usuario_id) AS em_comum
FROM assistiu a
JOIN assistiu o ON o.titulo_id = a.titulo_id AND o.usuario_id <> a.usuario_id
JOIN assistiu r ON r.usuario_id = o.usuario_id
WHERE a.usuario_id = 1
  AND r.titulo_id NOT IN (SELECT titulo_id FROM assistiu WHERE usuario_id = 1)
GROUP BY r.titulo_id ORDER BY em_comum DESC LIMIT 10;
```
- No SQL, cada salto é um JOIN que procura linhas por índice (custo cresce com o tamanho das tabelas). No grafo cada nó guarda ponteiros diretos para seus vizinhos (*index-free adjacency*): o custo depende de quantos vizinhos são visitados, não do tamanho total do banco.
- Com 2 saltos o SQL ainda vai bem com bons índices. A diferença explode com **profundidade**: "caminho entre dois atores" em SQL exige CTE recursiva ou N self-joins; em Cypher é uma linha (`shortestPath`).
- Cypher descreve o padrão desenhado (`(u)-[:ASSISTIU]->(t)<-[:ASSISTIU]-(o)`), e fica bem mais legível.
- Seja honestos se o professor perguntar: grafo não substitui o relacional (cobrança e faturamento ficam no grupo 1); ele é melhor para **relacionamentos profundos**.

## Perguntas que o professor pode fazer
- *Por que não usar PostgreSQL pra isso?* → ver seção acima.
- *O que é `MERGE`?* → cria o nó/aresta se não existir (evita duplicata).
- *O que é `shortestPath`?* → busca em largura do menor caminho entre dois nós.
- *Como o grupo 1 se conecta com o de vocês?* → `Usuario.id` do grafo é o mesmo `conta_id` do relacional; o grafo guarda só o comportamento de consumo.
- *O que é `PROFILE`?* → mostra o plano de execução e os "db hits".

## Divisão sugerida (cada um deve saber explicar tudo)
- **Pessoa 1**: Docker, docker-compose, carga dos dados (`seed.py`). Demonstra os containers e o modelo.
- **Pessoa 2**: consultas Cypher e a comparação com SQL. Demonstra o Neo4j Browser.
- **Pessoa 3**: aplicação (`app.py`) e relatório. Demonstra a interface.
