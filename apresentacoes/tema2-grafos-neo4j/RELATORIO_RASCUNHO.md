# Relatório — Grafo de Recomendações (Neo4j)
Laboratório de Banco de Dados — Prof. Eduardo Freitas — Sistema 2: Plataforma de Streaming — Grupo 2
Integrantes: Diogo, Henrique Levanteze de Oliveira e Daniel Oliveira da Silva

## 1. Aplicação
Módulo de recomendação de uma plataforma de streaming, usando o banco de grafos Neo4j. O grafo tem nós de usuários, títulos, atores, diretores e gêneros, ligados por arestas ASSISTIU, ATUOU_EM, DIRIGIU e PERTENCE_A. A aplicação (Flask, em container) consulta o banco em Cypher e exibe recomendações, "quem assistiu X também assistiu Y" e caminhos entre atores. Tudo roda via Docker Compose (containers neo4j e app).

## 2. Contribuições
- [Pessoa 1]: containerização e carga de 1000 usuários, 80 títulos e ~12 mil visualizações fictícias.
- [Pessoa 2]: consultas Cypher e comparação com SQL.
- [Pessoa 3]: interface web e relatório.

## 3. Uso do banco
Modelagem orientada a relacionamentos, restrições de unicidade, MERGE para cargas idempotentes, consultas por padrão de caminho, shortestPath e PROFILE para analisar o plano de execução. Justificativa: recomendações dependem de vários saltos; no grafo cada salto segue ponteiros diretos entre nós, enquanto no relacional cada salto é um JOIN, cujo custo cresce com a profundidade e o volume.

## 4. Aprendizados
[Escrevam com suas palavras: o que é um banco de grafos, quando vale mais que o relacional, dificuldades com Docker, o que aprenderam de Cypher. Máximo de 3 páginas no total.]
