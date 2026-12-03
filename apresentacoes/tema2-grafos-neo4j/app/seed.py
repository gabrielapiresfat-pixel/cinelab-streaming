"""Gera dados fictícios e carrega no Neo4j (só se o banco estiver vazio)."""
import random

random.seed(42)

GENEROS = ["Ação", "Comédia", "Drama", "Ficção Científica", "Terror", "Romance", "Documentário", "Animação"]
SUBST = ["Horizonte", "Segredo", "Verão", "Código", "Reino", "Farol", "Destino", "Labirinto", "Rio", "Vento"]
ADJ = ["Perdido", "Eterno", "Sombrio", "Distante", "Secreto", "Dourado", "Esquecido", "Invisível", "Final", "Selvagem"]
NOMES = ["Ana", "Bruno", "Carla", "Diego", "Elisa", "Felipe", "Gabriela", "Heitor", "Isabela", "João",
         "Karen", "Lucas", "Marina", "Nicolas", "Olívia", "Paulo", "Rafaela", "Sérgio", "Tatiana", "Vitor"]
SOBRENOMES = ["Silva", "Souza", "Costa", "Lima", "Alves", "Rocha", "Dias", "Nunes", "Melo", "Barros",
              "Pinto", "Ramos", "Freitas", "Teixeira", "Moraes"]

N_USUARIOS, N_TITULOS, N_DIRETORES, N_ATORES = 1000, 80, 12, 50


def pessoa(i):
    return f"{NOMES[i % len(NOMES)]} {SOBRENOMES[(i * 7 + i // len(NOMES)) % len(SOBRENOMES)]}"


def gerar():
    diretores = [pessoa(i) for i in range(N_DIRETORES)]
    atores = [pessoa(i + 100) + (" Jr." if i >= 45 else "") for i in range(N_ATORES)]
    combos = [(s, a) for s in SUBST for a in ADJ]
    random.shuffle(combos)
    titulos = []
    for i in range(N_TITULOS):
        s, a = combos[i]
        titulos.append({
            "id": f"T{i+1}", "nome": f"{s} {a}", "tipo": random.choice(["Filme", "Série"]),
            "ano": random.randint(2005, 2026),
            "generos": random.sample(GENEROS, random.choice([1, 2])),
            "diretor": random.choice(diretores),
            "atores": random.sample(atores, random.randint(4, 6)),
        })
    usuarios = [{"id": f"U{i+1}", "nome": pessoa(i + 300)} for i in range(N_USUARIOS)]
    por_genero = {g: [t for t in titulos if g in t["generos"]] for g in GENEROS}
    views = []
    for u in usuarios:
        favs = random.sample(GENEROS, 2)  # cada usuário tem 2 gêneros favoritos
        pool = [t for g in favs for t in por_genero[g]]
        vistos = set(t["id"] for t in random.sample(pool, min(len(pool), random.randint(6, 14))))
        vistos |= set(t["id"] for t in random.sample(titulos, random.randint(1, 4)))
        for tid in vistos:
            views.append({"u": u["id"], "t": tid, "nota": random.randint(1, 5)})
    return usuarios, titulos, views


def lotes(lista, n=2000):
    for i in range(0, len(lista), n):
        yield lista[i:i + n]


def carregar(driver):
    with driver.session() as s:
        if s.run("MATCH (u:Usuario) RETURN count(u) AS n").single()["n"] > 0:
            print("Banco já populado, pulando carga.")
            return
        for c in ["Usuario(id)", "Titulo(id)", "Ator(nome)", "Diretor(nome)", "Genero(nome)"]:
            lab, prop = c[:-1].split("(")
            s.run(f"CREATE CONSTRAINT IF NOT EXISTS FOR (n:{lab}) REQUIRE n.{prop} IS UNIQUE")
        usuarios, titulos, views = gerar()
        s.run("UNWIND $r AS r MERGE (u:Usuario {id:r.id}) SET u.nome=r.nome", r=usuarios)
        s.run("UNWIND $r AS r MERGE (t:Titulo {id:r.id}) SET t.nome=r.nome, t.tipo=r.tipo, t.ano=r.ano", r=titulos)
        s.run("UNWIND $r AS r MATCH (t:Titulo {id:r.id}) MERGE (d:Diretor {nome:r.diretor}) MERGE (d)-[:DIRIGIU]->(t)", r=titulos)
        s.run("UNWIND $r AS r MATCH (t:Titulo {id:r.id}) UNWIND r.generos AS g MERGE (x:Genero {nome:g}) MERGE (t)-[:PERTENCE_A]->(x)", r=titulos)
        s.run("UNWIND $r AS r MATCH (t:Titulo {id:r.id}) UNWIND r.atores AS a MERGE (x:Ator {nome:a}) MERGE (x)-[:ATUOU_EM]->(t)", r=titulos)
        for lote in lotes(views):
            s.run("UNWIND $r AS r MATCH (u:Usuario {id:r.u}), (t:Titulo {id:r.t}) MERGE (u)-[:ASSISTIU {nota:r.nota}]->(t)", r=lote)
        print(f"Carga concluída: {len(usuarios)} usuários, {len(titulos)} títulos, {len(views)} visualizações.")
