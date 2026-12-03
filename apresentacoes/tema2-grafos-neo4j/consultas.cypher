// Cole no Neo4j Browser (http://localhost:7474), uma de cada vez.
// Login: neo4j / senha12345

// 1) Visualizar o modelo
CALL db.schema.visualization();

// 2) Ver um pedaço do grafo (um título e tudo ligado a ele)
MATCH (t:Titulo {id:'T1'})-[r]-(x) RETURN t, r, x;

// 3) Recomendação: "quem assistiu o que o U1 assistiu também assistiu..."
MATCH (u:Usuario {id:'U1'})-[:ASSISTIU]->(:Titulo)<-[:ASSISTIU]-(o:Usuario)-[:ASSISTIU]->(rec:Titulo)
WHERE o <> u AND NOT (u)-[:ASSISTIU]->(rec)
RETURN rec.nome, count(DISTINCT o) AS usuarios_em_comum
ORDER BY usuarios_em_comum DESC LIMIT 10;

// 4) "Quem assistiu X também assistiu Y"
MATCH (x:Titulo {id:'T1'})<-[:ASSISTIU]-(:Usuario)-[:ASSISTIU]->(y:Titulo)
WHERE y <> x
RETURN y.nome, count(*) AS vezes ORDER BY vezes DESC LIMIT 10;

// 5) Caminho mais curto entre dois atores (mostra o grafo desenhado)
MATCH (a:Ator), (b:Ator) WHERE a.nome < b.nome
WITH a, b LIMIT 1
MATCH p = shortestPath((a)-[:ATUOU_EM*..10]-(b)) RETURN p;

// 6) Atores que mais trabalham com um diretor
MATCH (d:Diretor)-[:DIRIGIU]->(:Titulo)<-[:ATUOU_EM]-(a:Ator)
RETURN d.nome, a.nome, count(*) AS parcerias ORDER BY parcerias DESC LIMIT 10;

// 7) Gêneros mais assistidos
MATCH (:Usuario)-[:ASSISTIU]->(:Titulo)-[:PERTENCE_A]->(g:Genero)
RETURN g.nome, count(*) AS views ORDER BY views DESC;

// 8) Provar o ganho de performance: PROFILE mostra o plano e o nº de acessos ao banco
PROFILE MATCH (u:Usuario {id:'U1'})-[:ASSISTIU]->(:Titulo)<-[:ASSISTIU]-(o:Usuario)-[:ASSISTIU]->(rec:Titulo)
WHERE o <> u AND NOT (u)-[:ASSISTIU]->(rec)
RETURN rec.nome, count(DISTINCT o) AS n ORDER BY n DESC LIMIT 10;
