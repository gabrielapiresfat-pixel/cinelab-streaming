import sys, types, json, random
sys.modules['pymongo'] = types.SimpleNamespace(MongoClient=None)
sys.modules['pymongo.errors'] = types.SimpleNamespace(BulkWriteError=Exception)
A = '../apresentacoes'
# ---------- Tema 4: catálogo (mesmo gerador do grupo, semente 42)
sys.path.insert(0, A + '/tema4-documentos-mongodb/api')
from app import seed as s4
N = 1500
docs = [s4.gerar_titulo(i) for i in range(1, N + 1)]
for d in docs:
    d.pop('imagens', None); d.pop('trailer', None)
# ---------- Tema 2: grafo (mesmo gerador do grupo, semente 42)
sys.path.insert(0, A + '/tema2-grafos-neo4j/app')
import seed as s2
usuarios, titulos, views = s2.gerar()
# Integração (contrato media_id): cada título do grafo vira um documento do catálogo
rnd = random.Random(7)
for t in titulos:
    docs.append({
        "slug": "grafo-" + t["id"].lower(), "titulo": t["nome"],
        "tipo": "serie" if t["tipo"] == "Série" else "filme", "ano": t["ano"],
        "generos": t["generos"], "sinopse": "Título do grafo de recomendações (Tema 2).",
        "classificacao_indicativa": rnd.choice(["L", "10", "12", "14", "16"]),
        "idiomas_audio": ["pt-BR", "en"], "legendas": ["pt-BR", "es"],
        "elenco": [{"nome": a} for a in t["atores"]],
        "avaliacao": {"media": round(rnd.uniform(3.0, 5.0), 1), "votos": rnd.randint(100, 90000)},
        "ficha_tecnica": {"direcao": t["diretor"], "duracao_min": rnd.randint(85, 150)} if t["tipo"] != "Série" else {"criador": t["diretor"]},
        **({"temporadas": [{"numero": n, "episodios": [{"numero": e, "duracao_min": 45} for e in range(1, 9)]} for n in range(1, rnd.randint(1, 3) + 1)]} if t["tipo"] == "Série" else {}),
    })
import filmes as fdp
dp = fdp.documentos()
docs = dp + docs
import os; os.makedirs('../sistema/filmes', exist_ok=True)
json.dump(dp, open('../sistema/filmes/filmes_dominio_publico.json', 'w'), ensure_ascii=False, indent=1)
json.dump(docs, open('../docs/dados/catalogo.json', 'w'), ensure_ascii=False, separators=(',', ':'))
grafo = {"usuarios": usuarios[:50], "titulos": [{"id": t["id"], "nome": t["nome"], "ano": t["ano"], "tipo": t["tipo"], "diretor": t["diretor"], "atores": t["atores"], "generos": t["generos"]} for t in titulos],
         "views": [[v["u"], v["t"]] for v in views]}
json.dump(grafo, open('../docs/dados/grafo.json', 'w'), ensure_ascii=False, separators=(',', ':'))
print(len(docs), 'documentos |', len(usuarios), 'usuários |', len(titulos), 'títulos |', len(views), 'visualizações')
