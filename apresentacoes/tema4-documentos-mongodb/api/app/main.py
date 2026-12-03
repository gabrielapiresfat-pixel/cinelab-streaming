"""API de demonstração do Catálogo de Mídia e Metadados (MongoDB).

Cada endpoint existe para provar um ponto exigido no enunciado:
  - GET  /titulos/{slug}            -> detalhe completo com UMA leitura (sem joins)
  - GET  /busca                     -> busca textual + filtros em arrays (índices)
  - POST /titulos                   -> insere título com metadados arbitrários
  - PATCH /titulos/{slug}/metadados -> adiciona NOVOS campos sem migração
  - GET  /explain/busca             -> plano de execução: IXSCAN vs COLLSCAN
  - GET  /estatisticas/generos      -> aggregation pipeline
"""
from typing import Any, Optional

from fastapi import Body, FastAPI, HTTPException, Query
from pymongo.errors import DuplicateKeyError, WriteError

from .db import db, titulos

app = FastAPI(title="Catálogo de Mídia - Streaming", version="1.0")


def _limpar(doc: dict) -> dict:
    doc["_id"] = str(doc["_id"])
    return doc


def _resumo_plano(node: Any) -> dict:
    """Extrai estágio vencedor e índice usado de um plano do explain."""
    stages, indices = [], []

    def walk(n):
        if isinstance(n, dict):
            if "stage" in n:
                stages.append(n["stage"])
            if "indexName" in n:
                indices.append(n["indexName"])
            for v in n.values():
                walk(v)
        elif isinstance(n, list):
            for v in n:
                walk(v)

    walk(node)
    return {"estagios": stages, "indices": indices}


@app.get("/saude")
def saude():
    return {"ok": True, "documentos": titulos.estimated_document_count()}


@app.get("/titulos/{slug}")
def detalhe(slug: str):
    """Tela de detalhes: elenco, idiomas, legendas, temporadas e episódios em 1 leitura."""
    doc = titulos.find_one({"slug": slug})
    if not doc:
        raise HTTPException(404, "Título não encontrado")
    return _limpar(doc)


@app.get("/busca")
def busca(
    q: Optional[str] = Query(None, description="Texto livre (título, sinopse, elenco, direção)"),
    genero: Optional[str] = None,
    tipo: Optional[str] = Query(None, pattern="^(filme|serie|documentario)$"),
    idioma_audio: Optional[str] = None,
    legenda: Optional[str] = None,
    ano_min: Optional[int] = None,
    ano_max: Optional[int] = None,
    nota_min: Optional[float] = None,
    limite: int = Query(20, ge=1, le=100),
):
    filtro: dict[str, Any] = {}
    projecao = {"slug": 1, "titulo": 1, "tipo": 1, "ano": 1, "generos": 1, "avaliacao": 1, "imagens.poster": 1}
    ordenacao = [("avaliacao.media", -1)]

    if q:
        filtro["$text"] = {"$search": q, "$language": "portuguese"}
        projecao["relevancia"] = {"$meta": "textScore"}
        ordenacao = [("relevancia", {"$meta": "textScore"})]
    if genero:
        filtro["generos"] = genero
    if tipo:
        filtro["tipo"] = tipo
    if idioma_audio:
        filtro["idiomas_audio"] = idioma_audio
    if legenda:
        filtro["legendas"] = legenda
    if ano_min or ano_max:
        filtro["ano"] = {k: v for k, v in (("$gte", ano_min), ("$lte", ano_max)) if v}
    if nota_min is not None:
        filtro["avaliacao.media"] = {"$gte": nota_min}

    cur = titulos.find(filtro, projecao).sort(ordenacao).limit(limite)
    itens = [_limpar(d) for d in cur]
    return {"total_retornado": len(itens), "filtro": _serializavel(filtro), "itens": itens}


def _serializavel(filtro: dict) -> dict:
    return {k: v for k, v in filtro.items()}


@app.get("/autocomplete")
def autocomplete(prefixo: str = Query(..., min_length=2), limite: int = Query(8, ge=1, le=20)):
    """Sugestão por prefixo de título (varredura da coleção, sem índice dedicado)."""
    import re

    padrao = f"^{re.escape(prefixo)}"
    cur = titulos.find({"titulo": {"$regex": padrao, "$options": "i"}}, {"slug": 1, "titulo": 1}).limit(limite)
    return [_limpar(d) for d in cur]


@app.post("/titulos", status_code=201)
def criar(doc: dict = Body(..., description="Documento livre; núcleo é validado pelo $jsonSchema")):
    """Aceita qualquer metadado extra. Só o núcleo (slug, titulo, tipo, ano, generos, sinopse) é exigido."""
    try:
        res = titulos.insert_one(doc)
    except DuplicateKeyError:
        raise HTTPException(409, "slug já existe")
    except WriteError as e:
        raise HTTPException(422, f"Documento rejeitado pela validação do esquema: {e.details.get('errmsg')}")
    return {"id": str(res.inserted_id), "slug": doc["slug"]}


@app.put("/titulos/{slug}")
def editar(slug: str, campos: dict = Body(...)):
    """Edita campos de um título (inclusive do núcleo, como a sinopse). O slug não muda."""
    campos.pop("_id", None)
    campos.pop("slug", None)
    if any(k.startswith("$") for k in campos):
        raise HTTPException(400, "Operadores não permitidos")
    try:
        res = titulos.update_one({"slug": slug}, {"$set": campos})
    except WriteError as e:
        raise HTTPException(422, f"Rejeitado pela validação: {e.details.get('errmsg')}")
    if res.matched_count == 0:
        raise HTTPException(404, "Título não encontrado")
    return {"slug": slug, "atualizado": True}


@app.delete("/titulos/{slug}", status_code=204)
def excluir(slug: str):
    if titulos.delete_one({"slug": slug}).deleted_count == 0:
        raise HTTPException(404, "Título não encontrado")


@app.patch("/titulos/{slug}/metadados")
def adicionar_metadados(slug: str, campos: dict = Body(..., examples=[{"acessibilidade": {"audiodescricao": True, "libras": True}}])):
    """EVOLUÇÃO DE ESQUEMA: adiciona campos novos a um título com $set, sem ALTER TABLE.
    Os demais documentos continuam intactos e válidos (validationLevel=moderate)."""
    if any(k.startswith("$") for k in campos):
        raise HTTPException(400, "Operadores não permitidos")
    campos["schema_version"] = 2
    try:
        res = titulos.update_one({"slug": slug}, {"$set": campos})
    except WriteError as e:
        raise HTTPException(422, f"Rejeitado pela validação: {e.details.get('errmsg')}")
    if res.matched_count == 0:
        raise HTTPException(404, "Título não encontrado")
    return {"slug": slug, "atualizado": True, "campos": list(campos.keys())}


@app.get("/estatisticas/generos")
def estatisticas_generos():
    """Aggregation pipeline: quantidade e nota média por gênero (unwind em array)."""
    pipeline = [
        {"$unwind": "$generos"},
        {"$group": {"_id": "$generos", "titulos": {"$sum": 1}, "nota_media": {"$avg": "$avaliacao.media"}}},
        {"$project": {"_id": 0, "genero": "$_id", "titulos": 1, "nota_media": {"$round": ["$nota_media", 2]}}},
        {"$sort": {"titulos": -1}},
    ]
    return list(titulos.aggregate(pipeline))


@app.get("/estatisticas/campos")
def estatisticas_campos():
    """Mostra a heterogeneidade do catálogo: quais campos existem e em quantos documentos."""
    pipeline = [
        {"$project": {"campos": {"$map": {"input": {"$objectToArray": "$$ROOT"}, "as": "c", "in": "$$c.k"}}}},
        {"$unwind": "$campos"},
        {"$group": {"_id": "$campos", "documentos": {"$sum": 1}}},
        {"$project": {"_id": 0, "campo": "$_id", "documentos": 1}},
        {"$sort": {"documentos": -1}},
    ]
    return list(titulos.aggregate(pipeline))


@app.get("/explain/busca")
def explain_busca(
    genero: str = "Drama",
    tipo: str = "filme",
    ano_min: int = 2015,
    sem_indice: bool = Query(False, description="Força varredura completa (COLLSCAN) para comparar"),
):
    """Compara o plano de execução com e sem índice. Use sem_indice=true e false na apresentação."""
    cmd: dict[str, Any] = {
        "find": "titulos",
        "filter": {"tipo": tipo, "generos": genero, "ano": {"$gte": ano_min}},
        "sort": {"ano": -1},
        "limit": 20,
    }
    if sem_indice:
        cmd["hint"] = {"$natural": 1}
    res = db.command({"explain": cmd, "verbosity": "executionStats"})
    stats = res["executionStats"]
    return {
        "modo": "COLLSCAN forçado" if sem_indice else "otimizador escolhe o índice",
        "plano": _resumo_plano(res["queryPlanner"]["winningPlan"]),
        "documentos_examinados": stats["totalDocsExamined"],
        "chaves_examinadas": stats["totalKeysExamined"],
        "documentos_retornados": stats["nReturned"],
        "tempo_ms": stats["executionTimeMillis"],
    }
