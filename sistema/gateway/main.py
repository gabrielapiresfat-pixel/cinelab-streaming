"""CineLab · gateway da versão Docker.

A interface é a mesma do site (docs/). No site ela chama funções do Supabase;
aqui, as mesmas chamadas (/rest/v1/rpc/<nome>) são atendidas pelos bancos de verdade:

  Tema 1  PostgreSQL (t1-postgres)   contas, planos, faturas, painel e laboratório SQL
  Tema 2  Neo4j      (t2-neo4j)      grafo de visualizações, lido com Cypher
  Tema 3  Redis      (t3-api)        login, sessão, tokens e progresso pela API do grupo;
                     (t3-redis)      o laboratório lê as chaves direto do Redis, com TTL
  Tema 4  MongoDB    (t4-mongo)      catálogo de documentos
  Tema 5  InfluxDB   (tema5-ingest)  telemetria gravada pela API do grupo;
                     (tema5-influxdb) painel e pontos lidos com InfluxQL
"""
import os
import time
from datetime import date, datetime, timezone
from decimal import Decimal

import httpx
import psycopg
import redis
from fastapi import Body, FastAPI
from fastapi.responses import JSONResponse
from psycopg.rows import dict_row
from pymongo import MongoClient

T1_DSN = os.getenv("T1_DSN", "postgresql://admin:admin@t1-postgres:5432/lab_dados")
T3_API = os.getenv("T3_API", "http://t3-api:8000")
T3_REDIS = os.getenv("T3_REDIS", "redis://t3-redis:6379/0")
T4_MONGO = os.getenv("T4_MONGO", "mongodb://t4-mongo:27017")
T4_DB = os.getenv("T4_DB", "streaming")
T2_NEO4J = os.getenv("T2_NEO4J", "http://t2-neo4j:7474")
T2_AUTH = (os.getenv("T2_USER", "neo4j"), os.getenv("T2_PASSWORD", "senha12345"))
T5_INGEST = os.getenv("T5_INGEST", "http://tema5-ingest:8091")
T5_INFLUX = os.getenv("T5_INFLUX", "http://tema5-influxdb:8086")
T5_INFLUX_AUTH = {"db": "stream_telemetry", "u": os.getenv("T5_USER", "admin"), "p": os.getenv("T5_PASSWORD", "adminpass")}
SENHA_TESTE = os.getenv("SENHA_TESTE", "teste123")
TIER = {1: "basic", 2: "hd", 3: "4k"}

app = FastAPI(title="CineLab gateway (versão Docker)")
http = httpx.Client(timeout=15)
r3 = redis.Redis.from_url(T3_REDIS, decode_responses=True)
_mongo = None


class Erro(Exception):
    pass


def json_ok(v):
    if isinstance(v, Decimal):
        return float(v)
    if isinstance(v, (date, datetime)):
        return v.isoformat()
    if isinstance(v, dict):
        return {k: json_ok(x) for k, x in v.items()}
    if isinstance(v, (list, tuple)):
        return [json_ok(x) for x in v]
    return v


def pg():
    return psycopg.connect(T1_DSN, row_factory=dict_row, autocommit=True)


def consulta(sql, params=()):
    with pg() as c:
        return c.execute(sql, params).fetchall()


@app.on_event("startup")
def preparar():
    # vínculo entre o usuário do Tema 3 (login) e a conta do Tema 1 (assinatura)
    for _ in range(30):
        try:
            with pg() as c:
                c.execute("""CREATE TABLE IF NOT EXISTS vinculo_usuario (
                               user_id  BIGINT PRIMARY KEY,
                               email    VARCHAR(150) NOT NULL UNIQUE,
                               conta_id INT NOT NULL REFERENCES contas(conta_id))""")
            return
        except Exception:
            time.sleep(2)


# ------------------------------------------------------------ Tema 3: sessão pela API do grupo
def t3(metodo, caminho, token=None, **kw):
    h = {"Authorization": "Bearer " + token} if token else {}
    resp = http.request(metodo, T3_API + caminho, headers=h, **kw)
    corpo = resp.json() if resp.content else {}
    return resp.status_code, (corpo.get("data") if isinstance(corpo, dict) else corpo), corpo


def sessao(token):
    if not token:
        raise Erro("Sessão expirada")
    st, data, _ = t3("GET", "/auth/validate", token)
    if st != 200:
        raise Erro("Sessão expirada")
    return data  # {session_id, user_id}


def conta_do_usuario(user_id):
    rows = consulta("SELECT c.* FROM vinculo_usuario v JOIN contas c USING (conta_id) WHERE v.user_id = %s", (user_id,))
    if not rows:
        raise Erro("Conta não encontrada")
    return rows[0]


def preco(c, plano_id, dia=None):
    row = c.execute("""SELECT preco FROM historico_precos WHERE plano_id = %s AND vigencia_inicio <= %s
                       AND (vigencia_fim IS NULL OR vigencia_fim >= %s) ORDER BY vigencia_inicio DESC LIMIT 1""",
                    (plano_id, dia or date.today(), dia or date.today())).fetchone()
    return row["preco"] if row else None


def criar_conta(c, nome, email, plano, uf):
    conta_id = c.execute("SELECT GREATEST(COALESCE(MAX(conta_id), 0) + 1, 1000001) AS id FROM contas").fetchone()["id"]
    c.execute("INSERT INTO contas (conta_id, nome, email, uf, plano_id, data_cadastro) VALUES (%s,%s,%s,%s,%s,CURRENT_DATE)",
              (conta_id, nome[:100], email, (uf or "SP")[:2].upper(), plano))
    c.execute("""INSERT INTO faturas (conta_id, plano_id, competencia, data_vencimento, valor, forma_pagamento, status, data_pagamento)
                 VALUES (%s, %s, date_trunc('month', CURRENT_DATE)::date, CURRENT_DATE + 5, %s, 'pix', 'paga', CURRENT_DATE)""",
              (conta_id, plano, preco(c, plano)))
    return conta_id


def vincular(user_id, email, nome="", plano=3, uf="SP"):
    with pg() as c:
        if c.execute("SELECT 1 FROM vinculo_usuario WHERE user_id = %s", (user_id,)).fetchone():
            return
        with c.transaction():
            row = c.execute("SELECT conta_id FROM contas WHERE email = %s", (email,)).fetchone()
            conta_id = row["conta_id"] if row else criar_conta(c, nome or email.split("@")[0], email, plano, uf)
            c.execute("INSERT INTO vinculo_usuario VALUES (%s, %s, %s) ON CONFLICT (user_id) DO NOTHING", (user_id, email, conta_id))


def f_t3_cadastrar(p_nome="", p_email="", p_senha="", p_plano=3, p_uf="SP"):
    email = (p_email or "").strip().lower()
    if len(p_senha or "") < 6:
        raise Erro("A senha precisa ter pelo menos 6 caracteres")
    nome = (p_nome or "").strip() or email.split("@")[0]
    st, data, corpo = t3("POST", "/auth/register", json={"name": nome, "email": email, "password": p_senha})
    if st == 409:
        raise Erro("E-mail já cadastrado")
    if st >= 400:
        raise Erro(corpo.get("error") or corpo.get("detail") or "Não foi possível cadastrar")
    vincular(data["id"], email, nome, int(p_plano or 3), p_uf)
    return {"user_id": data["id"], "conta_id": conta_do_usuario(data["id"])["conta_id"]}


def f_t3_entrar(p_email="", p_senha=""):
    email = (p_email or "").strip().lower()
    st, data, _ = t3("POST", "/auth/login", json={"email": email, "password": p_senha})
    if st == 401 and p_senha == SENHA_TESTE:
        # contas da base do Tema 1 entram com a senha de teste: o usuário é criado no Tema 3 no primeiro acesso
        row = consulta("SELECT nome FROM contas WHERE email = %s", (email,))
        if row:
            t3("POST", "/auth/register", json={"name": row[0]["nome"], "email": email, "password": p_senha})
            st, data, _ = t3("POST", "/auth/login", json={"email": email, "password": p_senha})
    if st != 200:
        raise Erro("E-mail ou senha inválidos")
    vincular(data["user_id"], email)
    conta = conta_do_usuario(data["user_id"])
    return {"user_id": data["user_id"], "session_id": data["session_id"], "nome": conta["nome"], "email": email,
            "access_token": data["access_token"], "refresh_token": data["refresh_token"], "expires_in": data.get("expires_in", 900)}


def f_t3_renovar(p_refresh=""):
    st, data, _ = t3("POST", "/tokens/refresh", json={"refresh_token": p_refresh})
    if st != 200:
        raise Erro("Sessão expirada")
    # a API do Tema 3 renova só o access token; o refresh token continua o mesmo
    return {"access_token": data["access_token"], "refresh_token": data.get("refresh_token", p_refresh), "expires_in": data.get("expires_in", 900)}


def f_t3_validar(p_token=""):
    return sessao(p_token)


def f_t3_sair(p_token=""):
    t3("POST", "/auth/logout", p_token)
    return None


def f_t3_salvar_progresso(p_token="", p_conteudo="", p_posicao=0):
    st, data, _ = t3("PUT", f"/playback/{p_conteudo}", p_token, json={"position": max(int(p_posicao or 0), 0)})
    if st == 401:
        raise Erro("Sessão expirada")
    return {"content_id": p_conteudo, "position": p_posicao}


def f_t3_progresso_de(p_token="", p_conteudo=""):
    st, data, _ = t3("GET", f"/playback/{p_conteudo}", p_token)
    if st == 401:
        raise Erro("Sessão expirada")
    return data if st == 200 else None


def f_t3_continuar(p_token=""):
    st, data, _ = t3("GET", "/playback/continue", p_token)
    if st == 401:
        raise Erro("Sessão expirada")
    return [x for x in (data or []) if x]


def f_t3_saude():
    return {"ok": True}


def f_t3_inspecionar(p_token=""):
    """As chaves reais do Redis da sua sessão, com o TTL restante."""
    s = sessao(p_token)
    sid, uid = s["session_id"], s["user_id"]
    chaves = [{"chave": f"session:{sid}", "tipo": "string", "valor": r3.get(f"session:{sid}"), "ttl": r3.ttl(f"session:{sid}")},
              {"chave": f"user_sessions:{uid}", "tipo": "set", "valor": f"{r3.scard(f'user_sessions:{uid}')} sessões ativas",
               "ttl": r3.ttl(f"user_sessions:{uid}")}]
    for k in sorted(r3.smembers(f"session_tokens:{sid}")):
        if r3.exists(k):
            tipo, tok = k.split(":", 1)
            chaves.append({"chave": f"{tipo}:{tok[:10]}…", "tipo": "string", "valor": r3.get(k), "ttl": r3.ttl(k)})
    for k in sorted(r3.scan_iter(f"progress:{uid}:*", count=200)):
        h = r3.hgetall(k)
        chaves.append({"chave": k, "tipo": "hash", "valor": f"position {h.get('position')}, last_access {h.get('last_access')}", "ttl": None})
    cont = r3.zrevrange(f"continue:{uid}", 0, 9)
    chaves.append({"chave": f"continue:{uid}", "tipo": "zset", "valor": ", ".join(cont) or "(vazio)", "ttl": None})
    if r3.exists(f"rate:{uid}"):
        chaves.append({"chave": f"rate:{uid}", "tipo": "string", "valor": r3.get(f"rate:{uid}"), "ttl": r3.ttl(f"rate:{uid}")})
    for c in chaves:
        if c["ttl"] is not None and c["ttl"] < 0:
            c["ttl"] = None
    return {"chaves": chaves}


# ------------------------------------------------------------ Tema 1: PostgreSQL
def _minha_conta(c, conta):
    planos = c.execute("SELECT * FROM planos ORDER BY plano_id").fetchall()
    for p in planos:
        p["plan_tier"] = TIER.get(p["plano_id"], "hd")
        p["preco"] = preco(c, p["plano_id"])
    plano = next((dict(p) for p in planos if p["plano_id"] == conta["plano_id"]), None)
    faturas = c.execute("""SELECT f.competencia, f.valor, f.status, f.forma_pagamento, p.nome AS plano
                           FROM faturas f JOIN planos p USING (plano_id) WHERE f.conta_id = %s ORDER BY f.competencia DESC""",
                        (conta["conta_id"],)).fetchall()
    return {"conta_id": conta["conta_id"], "nome": conta["nome"], "uf": conta["uf"], "data_cadastro": conta["data_cadastro"],
            "status": conta.get("status"), "plano": plano, "preco_atual": preco(c, conta["plano_id"]),
            "planos": planos, "faturas": faturas}


def f_t1_minha_conta(p_token=""):
    s = sessao(p_token)
    conta = conta_do_usuario(s["user_id"])
    with pg() as c:
        return _minha_conta(c, conta)


def f_t1_trocar_plano(p_token="", p_plano=0):
    s = sessao(p_token)
    conta = conta_do_usuario(s["user_id"])
    with pg() as c:
        if not c.execute("SELECT 1 FROM planos WHERE plano_id = %s", (p_plano,)).fetchone():
            raise Erro("Plano inválido")
        with c.transaction():  # conta e fatura do mês mudam juntas
            c.execute("UPDATE contas SET plano_id = %s WHERE conta_id = %s", (p_plano, conta["conta_id"]))
            c.execute("""UPDATE faturas SET plano_id = %s, valor = %s
                         WHERE conta_id = %s AND competencia = date_trunc('month', CURRENT_DATE)::date""",
                      (p_plano, preco(c, p_plano), conta["conta_id"]))
        return _minha_conta(c, c.execute("SELECT * FROM contas WHERE conta_id = %s", (conta["conta_id"],)).fetchone())


def f_t1_painel():
    with pg() as c:
        one = lambda q: c.execute(q).fetchone()
        return {
            "contas": one("SELECT count(*) AS n FROM contas")["n"],
            "faturas": one("SELECT count(*) AS n FROM faturas")["n"],
            "faturamento_total": one("SELECT sum(valor) AS v FROM faturas WHERE status = 'paga'")["v"],
            "mensal": c.execute("""SELECT competencia AS mes, round(sum(valor), 2) AS faturamento, count(DISTINCT conta_id) AS assinantes,
                                          round(sum(valor) / count(DISTINCT conta_id), 2) AS ticket_medio
                                   FROM faturas WHERE status = 'paga' AND competencia <= '2025-12-01'
                                   GROUP BY competencia ORDER BY competencia""").fetchall(),
            "por_plano": c.execute("""SELECT p.nome AS plano, round(sum(f.valor), 2) AS faturamento
                                      FROM faturas f JOIN planos p USING (plano_id) WHERE f.status = 'paga'
                                      GROUP BY p.nome ORDER BY 2 DESC""").fetchall(),
            "inadimplencia": c.execute("""SELECT forma_pagamento, count(*) AS faturas,
                                                 round(100.0 * avg((status <> 'paga')::int), 2) AS pct_nao_paga,
                                                 round(coalesce(sum(valor) FILTER (WHERE status <> 'paga'), 0), 2) AS valor_em_aberto
                                          FROM faturas GROUP BY forma_pagamento ORDER BY pct_nao_paga DESC""").fetchall(),
            "top_uf": c.execute("""SELECT c.uf, count(DISTINCT c.conta_id) AS contas, round(sum(f.valor), 2) AS faturamento
                                   FROM faturas f JOIN contas c USING (conta_id) WHERE f.status = 'paga'
                                   GROUP BY c.uf ORDER BY faturamento DESC LIMIT 10""").fetchall(),
            "churn_pct": one("SELECT round(100.0 * avg((data_cancelamento IS NOT NULL)::int), 1) AS v FROM contas WHERE conta_id < 1000000")["v"],
        }


CONSULTAS = {
    "q1_mensal": """SELECT competencia AS mes,
       ROUND(SUM(valor), 2)                            AS faturamento,
       COUNT(DISTINCT conta_id)                        AS assinantes,
       ROUND(SUM(valor) / COUNT(DISTINCT conta_id), 2) AS ticket_medio
FROM faturas
WHERE status = 'paga' AND competencia BETWEEN '2025-01-01' AND '2025-12-01'
GROUP BY competencia
ORDER BY competencia""",
    "q2_plano": """SELECT p.nome AS plano, ROUND(SUM(f.valor), 2) AS faturamento, COUNT(*) AS faturas_pagas
FROM faturas f
JOIN planos p ON p.plano_id = f.plano_id
WHERE f.status = 'paga'
GROUP BY p.nome
ORDER BY faturamento DESC""",
    "q3_inadimplencia": """SELECT forma_pagamento,
       COUNT(*) AS faturas,
       ROUND(100.0 * AVG((status <> 'paga')::INT), 2) AS pct_nao_paga,
       ROUND(SUM(valor) FILTER (WHERE status <> 'paga'), 2) AS valor_em_aberto
FROM faturas
GROUP BY forma_pagamento
ORDER BY pct_nao_paga DESC""",
    "q4_uf": """SELECT c.uf, COUNT(DISTINCT c.conta_id) AS contas, ROUND(SUM(f.valor), 2) AS faturamento
FROM faturas f
JOIN contas c ON c.conta_id = f.conta_id
WHERE f.status = 'paga'
GROUP BY c.uf
ORDER BY faturamento DESC
LIMIT 10""",
    "q5_churn": """SELECT p.nome AS plano, COUNT(*) AS contas,
       COUNT(c.data_cancelamento) AS cancelaram,
       ROUND(100.0 * COUNT(c.data_cancelamento) / COUNT(*), 1) AS pct_churn
FROM contas c
JOIN planos p ON p.plano_id = c.plano_id
WHERE c.conta_id < 1000000
GROUP BY p.nome
ORDER BY pct_churn DESC""",
    "q6_reajuste": """SELECT p.nome AS plano, h.vigencia_inicio, h.vigencia_fim, h.preco
FROM historico_precos h
JOIN planos p ON p.plano_id = h.plano_id
ORDER BY p.plano_id, h.vigencia_inicio""",
    "q7_assinante": """SELECT c.nome, p.nome AS plano, f.competencia, f.valor, f.forma_pagamento, f.status
FROM contas c
JOIN planos p  ON p.plano_id = c.plano_id
JOIN faturas f ON f.conta_id = c.conta_id
WHERE c.email = 'sofia.15225@email.com'
ORDER BY f.competencia DESC
LIMIT 12""",
}
INTEGRIDADE = {
    "i1_duplicada": """INSERT INTO faturas (conta_id, plano_id, competencia, data_vencimento, valor, forma_pagamento, status, data_pagamento)
VALUES (15225, 1, '2025-12-01', '2025-12-10', 20.90, 'pix', 'paga', '2025-12-05');
-- a conta 15225 já tem fatura de dez/2025: UNIQUE (conta_id, competencia)""",
    "i2_status": """INSERT INTO faturas (conta_id, plano_id, competencia, data_vencimento, valor, forma_pagamento, status)
VALUES (15225, 1, '2026-01-01', '2026-01-10', 20.90, 'pix', 'atrasada');
-- status só pode ser paga, pendente ou falhou: CHECK""",
    "i3_orfa": """INSERT INTO faturas (conta_id, plano_id, competencia, data_vencimento, valor, forma_pagamento, status, data_pagamento)
VALUES (999999, 1, '2026-01-01', '2026-01-10', 20.90, 'pix', 'paga', '2026-01-05');
-- não existe a conta 999999: FOREIGN KEY""",
}


def f_t1_executar(p_nome="", p_explicar=False):
    with pg() as c:
        if p_nome in INTEGRIDADE:
            sql = INTEGRIDADE[p_nome]
            ini = time.perf_counter()
            try:
                with c.transaction():
                    c.execute(sql.split(";")[0])
                    raise Erro("nao_deveria_gravar")
            except (psycopg.errors.UniqueViolation, psycopg.errors.CheckViolation, psycopg.errors.ForeignKeyViolation) as e:
                return {"sql": sql, "recusado": True, "erro": str(e).splitlines()[0],
                        "ms": round((time.perf_counter() - ini) * 1000, 2)}
        if p_nome not in CONSULTAS:
            raise Erro("Consulta desconhecida")
        sql = CONSULTAS[p_nome]
        ini = time.perf_counter()
        linhas = c.execute(sql).fetchall()
        ms = round((time.perf_counter() - ini) * 1000, 2)
        plano = ""
        if p_explicar:
            plano = "\n".join(r["QUERY PLAN"] for r in c.execute("EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF, SUMMARY OFF) " + sql).fetchall())
        return {"sql": sql, "linhas": linhas, "plano": plano, "ms": ms}


# ------------------------------------------------------------ Tema 4: MongoDB
def mongo():
    global _mongo
    if _mongo is None:
        _mongo = MongoClient(T4_MONGO, serverSelectionTimeoutMS=5000)[T4_DB]
    return _mongo


def f_t4_catalogo(p_limite=1500):
    """Os documentos do catálogo: os clássicos (com vídeo), os títulos do grafo e parte do acervo gerado pelo grupo."""
    t = mongo()["titulos"]
    sem_id = {"_id": 0}
    especiais = list(t.find({"$or": [{"video": {"$exists": True}}, {"slug": {"$regex": "^grafo-"}}]}, sem_id))
    vistos = {d["slug"] for d in especiais}
    resto = [d for d in t.find({"video": {"$exists": False}, "slug": {"$not": {"$regex": "^grafo-"}}}, sem_id).limit(int(p_limite)) if d["slug"] not in vistos]
    return especiais + resto


CONSULTAS_T4 = [
    ("find", {"slug": "dp-nosferatu-eine-symphonie-des-grauens-1922"}, None, None),
    ("find", {"generos": "Terror", "ano": {"$lt": 1930}}, {"_id": 0, "titulo": 1, "ano": 1, "generos": 1}, None),
    ("find", {"video": {"$exists": True}}, {"_id": 0, "titulo": 1, "video.fonte": 1, "video.duracao_s": 1}, None),
    ("find", {"tipo": "serie", "temporadas.2": {"$exists": True}}, {"_id": 0, "titulo": 1, "temporadas.numero": 1}, None),
    ("find", {"$text": {"$search": "Chaplin vagabundo"}}, {"_id": 0, "titulo": 1, "ano": 1, "score": {"$meta": "textScore"}},
     [("score", {"$meta": "textScore"})]),
    ("aggregate", [{"$unwind": "$generos"}, {"$group": {"_id": "$generos", "total": {"$sum": 1}}}, {"$sort": {"total": -1}}], None, None),
    ("aggregate", [{"$project": {"campos": {"$objectToArray": "$$ROOT"}}}, {"$unwind": "$campos"},
                   {"$group": {"_id": "$campos.k", "documentos": {"$sum": 1}}}, {"$sort": {"documentos": -1}}], None, None),
]


def _estagios(plano, saida):
    if isinstance(plano, dict):
        st = plano.get("stage")
        if st:
            saida.append(f"{st} {plano['indexName']}" if plano.get("indexName") else st)
        for k in ("inputStage", "queryPlan"):
            _estagios(plano.get(k), saida)
        for filho in plano.get("inputStages", []):
            _estagios(filho, saida)
    return saida


def f_t4_consulta(p_i=0):
    """Roda no MongoDB a mesma consulta do mongosh mostrada no laboratório, com o plano escolhido (explain)."""
    t = mongo()["titulos"]
    tipo, filtro, proj, ordem = CONSULTAS_T4[int(p_i)]
    ini = time.perf_counter()
    if tipo == "find":
        cur = t.find(filtro, proj if proj is not None else {"_id": 0})
        if ordem:
            cur = cur.sort(ordem)
        docs = list(cur)
    else:
        docs = list(t.aggregate(filtro))
    ms = round((time.perf_counter() - ini) * 1000, 1)
    examinados, indice = None, "pipeline sobre toda a coleção" if tipo == "aggregate" else ""
    try:
        if tipo == "find":
            ex = mongo().command("explain", {"find": "titulos", "filter": filtro, **({"projection": proj} if proj else {})},
                                 verbosity="executionStats")
            examinados = ex["executionStats"]["totalDocsExamined"]
            indice = " → ".join(reversed(_estagios(ex["queryPlanner"]["winningPlan"], [])))
        else:
            examinados = t.estimated_document_count()
    except Exception:
        pass
    return {"docs": docs[:50], "total": len(docs), "examinados": examinados, "indice": indice, "ms": ms}


# ------------------------------------------------------------ Tema 2: Neo4j (Cypher pela API HTTP)
def cypher(*consultas):
    resp = http.post(f"{T2_NEO4J}/db/neo4j/tx/commit", auth=T2_AUTH,
                     json={"statements": [{"statement": q} for q in consultas]})
    corpo = resp.json()
    if corpo.get("errors"):
        raise Erro(corpo["errors"][0].get("message", "Erro no Neo4j"))
    return [[dict(zip(res["columns"], d["row"])) for d in res["data"]] for res in corpo["results"]]


def f_t2_grafo():
    usuarios, titulos, views = cypher(
        "MATCH (u:Usuario) RETURN u.id AS id, u.nome AS nome ORDER BY toInteger(substring(u.id, 1)) LIMIT 50",
        """MATCH (t:Titulo)
           OPTIONAL MATCH (d:Diretor)-[:DIRIGIU]->(t)
           OPTIONAL MATCH (a:Ator)-[:ATUOU_EM]->(t)
           OPTIONAL MATCH (t)-[:PERTENCE_A]->(g:Genero)
           RETURN t.id AS id, t.nome AS nome, t.ano AS ano, t.tipo AS tipo, head(collect(DISTINCT d.nome)) AS diretor,
                  collect(DISTINCT a.nome) AS atores, collect(DISTINCT g.nome) AS generos
           ORDER BY toInteger(substring(t.id, 1))""",
        "MATCH (u:Usuario)-[:ASSISTIU]->(t:Titulo) RETURN u.id AS u, t.id AS t")
    return {"usuarios": usuarios, "titulos": titulos, "views": [[v["u"], v["t"]] for v in views]}


# ------------------------------------------------------------ Tema 5: InfluxDB
def influx(q):
    resp = http.get(f"{T5_INFLUX}/query", params={**T5_INFLUX_AUTH, "q": q, "epoch": "ms"})
    res = resp.json().get("results", [{}])
    saida = []
    for r in res:
        if r.get("error"):
            raise Erro(r["error"])
        for s in r.get("series", []):
            for v in s.get("values", []):
                saida.append({**(s.get("tags") or {}), **dict(zip(s["columns"], v))})
    return saida


def iso(ms):
    return datetime.fromtimestamp(ms / 1000, tz=timezone.utc).isoformat()


def f_t5_registrar(p_token="", p=None):
    s = sessao(p_token)
    p = p or {}
    ponto = {"session_id": s["session_id"], "user_id": str(s["user_id"]), "media_id": p.get("media_id"), "plan_tier": p.get("plan_tier"),
             "device": p.get("device"), "network": p.get("network"), "cdn_node": p.get("cdn_node"), "resolution": p.get("resolution"),
             "status": p.get("status"), "bitrate_kbps": p.get("bitrate_kbps"), "buffer_health_s": p.get("buffer_health_s"),
             "rebuffer_ms": p.get("rebuffer_ms"), "dropped_frames": p.get("dropped_frames"), "latency_ms": p.get("latency_ms")}
    http.post(f"{T5_INGEST}/api/v1/telemetry", json=ponto)
    return None


def f_t5_resumo():
    eventos = influx('SELECT count("bitrate_kbps") AS n FROM "stream_metrics" WHERE time > now() - 1h')
    ativas = influx('SELECT last("bitrate_kbps") FROM "stream_metrics" WHERE time > now() - 2m GROUP BY "session_id"')
    por_plano = influx('''SELECT mean("bitrate_kbps") AS b, mean("buffer_health_s") AS buf, sum("is_buffer_event") AS trav, count("bitrate_kbps") AS n
                          FROM "stream_metrics" WHERE time > now() - 1h GROUP BY "plan_tier"''')
    por_minuto = influx('''SELECT mean("bitrate_kbps") AS b, count("bitrate_kbps") AS n FROM "stream_metrics"
                           WHERE time > now() - 30m GROUP BY time(1m) fill(none)''')
    return {
        "eventos_1h": eventos[0]["n"] if eventos else 0,
        "sessoes_ativas": len(ativas),
        "por_plano": [{"plan_tier": x["plan_tier"], "bitrate_medio": round(x["b"] or 0), "buffer_medio": round(x["buf"] or 0, 1),
                       "travamentos": int(x["trav"] or 0), "eventos": x["n"]} for x in sorted(por_plano, key=lambda x: x["plan_tier"])] or None,
        "por_minuto": [{"minuto": iso(x["time"]), "bitrate_medio": round(x["b"] or 0), "eventos": x["n"]} for x in por_minuto] or None,
    }


def f_t5_pontos(p_token="", p_limite=60):
    s = sessao(p_token)
    limite = min(max(int(p_limite or 60), 1), 200)
    uid = str(s["user_id"]).replace("'", "")
    pontos = influx(f'''SELECT "session_id", "media_id", "plan_tier", "resolution", "status", "bitrate_kbps", "buffer_health_s",
                               "rebuffer_ms", "dropped_frames", "latency_ms"
                        FROM "stream_metrics" WHERE "user_id" = '{uid}' ORDER BY time DESC LIMIT {limite}''')
    for x in pontos:
        x["ts"] = iso(x.pop("time"))
    return list(reversed(pontos))


# ------------------------------------------------------------ rota única, igual à do Supabase
FUNCOES = {nome[2:]: f for nome, f in globals().items() if nome.startswith("f_")}


@app.post("/rest/v1/rpc/{nome}")
def rpc(nome: str, args: dict = Body(default={})):
    f = FUNCOES.get(nome)
    if not f:
        return JSONResponse({"message": f"Função {nome} não existe"}, status_code=404)
    try:
        return JSONResponse(json_ok(f(**(args or {}))))
    except Erro as e:
        return JSONResponse({"message": str(e)}, status_code=400)
    except TypeError as e:
        return JSONResponse({"message": f"Parâmetros inválidos: {e}"}, status_code=400)
    except Exception as e:
        return JSONResponse({"message": f"{type(e).__name__}: {e}"}, status_code=502)


@app.get("/health")
def health():
    return {"ok": True, "funcoes": sorted(FUNCOES)}
