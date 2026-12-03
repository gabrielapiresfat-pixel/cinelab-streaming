"""Popula a coleção `titulos` com dados fictícios, mas com variedade realista de metadados.

Ideia central da demo: cada título tem atributos diferentes na `ficha_tecnica`
(filmes têm bilheteria, séries têm temporadas/episódios embutidos, documentários
têm pesquisadores etc.) e nada disso exige migração de esquema.
"""
import os
import random
import re
import time
import unicodedata

from pymongo import MongoClient
from pymongo.errors import BulkWriteError

MONGO_URI = os.getenv("MONGO_URI", "mongodb://localhost:27017")
MONGO_DB = os.getenv("MONGO_DB", "streaming")
SEED_COUNT = int(os.getenv("SEED_COUNT", "5000"))

random.seed(42)  # dados reprodutíveis entre execuções

GENEROS = ["Drama", "Comédia", "Ação", "Ficção Científica", "Terror", "Romance",
           "Suspense", "Animação", "Fantasia", "Crime", "Aventura", "Musical", "Guerra"]
IDIOMAS = ["pt-BR", "en", "es", "fr", "ja", "ko", "de", "it"]
CLASSIF = ["L", "10", "12", "14", "16", "18"]
PAISES = ["Brasil", "EUA", "Reino Unido", "Japão", "Coreia do Sul", "França", "México", "Espanha", "Alemanha"]

NOMES = ["Ana", "Bruno", "Carla", "Diego", "Elisa", "Fábio", "Giovana", "Henrique", "Isabela", "João",
         "Karina", "Lucas", "Marina", "Nicolas", "Olívia", "Paulo", "Renata", "Samuel", "Tânia", "Vítor"]
SOBRENOMES = ["Silva", "Souza", "Oliveira", "Santos", "Lima", "Pereira", "Costa", "Almeida", "Ribeiro",
              "Carvalho", "Gomes", "Martins", "Rocha", "Barbosa", "Moreira", "Nunes"]

ADJ = ["Último", "Silencioso", "Perdido", "Eterno", "Sombrio", "Distante", "Dourado", "Secreto", "Fatal",
       "Invisível", "Selvagem", "Cruel", "Luminoso", "Esquecido", "Ardente", "Frágil"]
SUBS = ["Horizonte", "Império", "Segredo", "Verão", "Código", "Jardim", "Caminho", "Reino", "Destino",
        "Abismo", "Farol", "Tempestade", "Laço", "Oásis", "Fronteira", "Eco"]
TEMAS = [
    "uma detetive aposentada volta a investigar um caso antigo",
    "dois irmãos disputam a herança de uma fazenda no interior",
    "uma equipe de cientistas descobre um sinal vindo do espaço profundo",
    "um chef tenta salvar o restaurante da família da falência",
    "uma jovem atleta enfrenta o preconceito para chegar às Olimpíadas",
    "um grupo de amigos fica preso em uma cidade isolada pela neve",
    "um hacker precisa provar a própria inocência antes que seja tarde",
    "uma orquestra de bairro se prepara para o maior concerto de sua história",
    "um professor descobre um segredo que muda a história da cidade",
    "uma piloto de corrida luta para reconstruir a carreira após um acidente",
]


def slugify(texto: str) -> str:
    texto = unicodedata.normalize("NFKD", texto).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", texto.lower()).strip("-")


def pessoa() -> str:
    return f"{random.choice(NOMES)} {random.choice(SOBRENOMES)}"


def gerar_titulo(i: int) -> dict:
    tipo = random.choices(["filme", "serie", "documentario"], weights=[55, 35, 10])[0]
    nome = f"O {random.choice(SUBS)} {random.choice(ADJ)}"
    titulo = f"{nome} {i}" if i % 7 == 0 else nome  # alguns repetidos, slug é único com sufixo
    slug = f"{slugify(titulo)}-{i}"
    ano = random.randint(1985, 2026)
    generos = random.sample(GENEROS, k=random.randint(1, 3))
    audio = ["pt-BR"] + random.sample([x for x in IDIOMAS if x != "pt-BR"], k=random.randint(0, 3))
    legendas = random.sample(IDIOMAS, k=random.randint(1, 5))

    doc = {
        "slug": slug,
        "titulo": titulo,
        "tipo": tipo,
        "ano": ano,
        "generos": generos,
        "sinopse": f"{random.choice(TEMAS).capitalize()}. {random.choice(TEMAS).capitalize()}.",
        "classificacao_indicativa": random.choice(CLASSIF),
        "schema_version": 1,
        "idiomas_audio": audio,
        "legendas": legendas,
        "pais_origem": random.choice(PAISES),
        "elenco": [{"nome": pessoa(), "personagem": f"{random.choice(NOMES)}"} for _ in range(random.randint(3, 6))],
        "avaliacao": {"media": round(random.uniform(1.5, 5.0), 1), "votos": random.randint(10, 250000)},
        "midia": {
            "resolucoes": random.sample(["SD", "HD", "FHD", "4K"], k=random.randint(1, 4)),
            "hdr": random.random() < 0.3,
            "dolby_atmos": random.random() < 0.2,
        },
        "imagens": {
            "poster": f"https://cdn.exemplo.com/posters/{slug}.jpg",
            "banner": f"https://cdn.exemplo.com/banners/{slug}.jpg",
        },
        "tags": random.sample(["premiado", "cult", "familia", "baseado-em-fatos", "classico",
                               "lancamento", "maratona", "independente"], k=random.randint(0, 3)),
    }

    # ---- ficha técnica VARIÁVEL por tipo ----
    if tipo == "filme":
        doc["ficha_tecnica"] = {
            "direcao": pessoa(),
            "duracao_min": random.randint(75, 190),
            "orcamento_usd": random.randint(1, 250) * 1_000_000,
            "bilheteria_usd": random.randint(1, 900) * 1_000_000,
            "trilha_sonora": pessoa(),
        }
    elif tipo == "serie":
        temporadas = []
        for t in range(1, random.randint(1, 4) + 1):
            temporadas.append({
                "numero": t,
                "episodios": [
                    {"numero": e, "titulo": f"Episódio {e}", "duracao_min": random.randint(25, 65)}
                    for e in range(1, random.randint(6, 10) + 1)
                ],
            })
        doc["ficha_tecnica"] = {
            "criador": pessoa(),
            "emissora_original": random.choice(["HBO", "Netflix", "Globo", "BBC", "NHK", "tvN"]),
            "em_andamento": random.random() < 0.4,
        }
        doc["temporadas"] = temporadas  # embutido: evita JOIN titulo -> temporada -> episodio
    else:
        doc["ficha_tecnica"] = {
            "direcao": pessoa(),
            "duracao_min": random.randint(40, 120),
            "pesquisadores": [pessoa() for _ in range(random.randint(1, 3))],
            "tema_central": random.choice(["natureza", "história", "ciência", "esporte", "música"]),
        }

    # Campos esporádicos: só alguns documentos têm (comportamento típico de catálogo)
    if random.random() < 0.08:
        doc["premios"] = [{"nome": random.choice(["Oscar", "Cannes", "Emmy", "Grande Prêmio do Cinema Brasileiro"]),
                           "categoria": random.choice(["Melhor Roteiro", "Melhor Direção", "Melhor Atriz"]),
                           "ano": min(ano + 1, 2026)}]
    if random.random() < 0.05:
        doc["destaque"] = True
        doc["destaque_ate"] = f"2026-{random.randint(12, 12):02d}-{random.randint(1, 31):02d}"
    if random.random() < 0.15:
        doc["trailer"] = {"url": f"https://cdn.exemplo.com/trailers/{slug}.mp4", "duracao_s": random.randint(45, 150)}

    return doc


def main() -> None:
    client = MongoClient(MONGO_URI, serverSelectionTimeoutMS=60000)
    col = client[MONGO_DB]["titulos"]

    atual = col.estimated_document_count()
    if atual >= SEED_COUNT:
        print(f"[seed] coleção já tem {atual} documentos; nada a fazer.")
        return

    print(f"[seed] inserindo {SEED_COUNT} títulos (existentes: {atual})...")
    t0 = time.time()
    lote = []
    inseridos = 0
    for i in range(1, SEED_COUNT + 1):
        lote.append(gerar_titulo(i))
        if len(lote) == 500:
            inseridos += _inserir(col, lote)
            lote = []
    if lote:
        inseridos += _inserir(col, lote)
    print(f"[seed] {inseridos} documentos inseridos em {time.time() - t0:.1f}s.")


def _inserir(col, lote) -> int:
    try:
        return len(col.insert_many(lote, ordered=False).inserted_ids)
    except BulkWriteError as e:
        # slugs duplicados de execuções anteriores: ignora e segue
        return e.details.get("nInserted", 0)


if __name__ == "__main__":
    main()
