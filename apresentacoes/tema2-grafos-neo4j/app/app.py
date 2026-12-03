import os, time
from flask import Flask, jsonify, request, Response
from neo4j import GraphDatabase
from seed import carregar

driver = None
for _ in range(60):
    try:
        driver = GraphDatabase.driver(os.environ["NEO4J_URI"], auth=(os.environ["NEO4J_USER"], os.environ["NEO4J_PASSWORD"]))
        driver.verify_connectivity()
        break
    except Exception:
        time.sleep(2)
carregar(driver)

app = Flask(__name__)

Q_RECOMENDAR = """MATCH (u:Usuario {id:$id})-[:ASSISTIU]->(:Titulo)<-[:ASSISTIU]-(o:Usuario)-[:ASSISTIU]->(rec:Titulo)
WHERE o <> u AND NOT (u)-[:ASSISTIU]->(rec)
RETURN rec.nome AS titulo, rec.ano AS ano, count(DISTINCT o) AS usuarios_em_comum
ORDER BY usuarios_em_comum DESC LIMIT 10"""

Q_TAMBEM = """MATCH (x:Titulo {id:$id})<-[:ASSISTIU]-(:Usuario)-[:ASSISTIU]->(y:Titulo)
WHERE y <> x
RETURN y.nome AS titulo, count(*) AS quem_assistiu_tambem
ORDER BY quem_assistiu_tambem DESC LIMIT 10"""

Q_CAMINHO = """MATCH (a:Ator {nome:$a}), (b:Ator {nome:$b})
MATCH p = shortestPath((a)-[:ATUOU_EM*..10]-(b))
RETURN [n IN nodes(p) | n.nome] AS caminho, length(p) AS saltos"""

Q_DIRETOR = """MATCH (u:Usuario {id:$id})-[:ASSISTIU]->(:Titulo)<-[:DIRIGIU]-(d:Diretor)-[:DIRIGIU]->(rec:Titulo)
WHERE NOT (u)-[:ASSISTIU]->(rec)
RETURN rec.nome AS titulo, d.nome AS diretor, count(*) AS afinidade
ORDER BY afinidade DESC LIMIT 10"""


def rodar(query, **params):
    t0 = time.perf_counter()
    with driver.session() as s:
        rows = s.run(query, **params).data()
    return jsonify({"query": query, "rows": rows, "ms": round((time.perf_counter() - t0) * 1000, 1)})


@app.get("/api/opcoes")
def opcoes():
    with driver.session() as s:
        us = s.run("MATCH (u:Usuario) RETURN u.id AS id, u.nome AS nome ORDER BY toInteger(substring(u.id,1)) LIMIT 50").data()
        ts = s.run("MATCH (t:Titulo) RETURN t.id AS id, t.nome AS nome ORDER BY t.nome").data()
        ats = s.run("MATCH (a:Ator) RETURN a.nome AS nome ORDER BY a.nome").data()
        st = s.run("""MATCH (n) WITH count(n) AS nos
                      MATCH ()-[r]->() RETURN nos, count(r) AS arestas""").single()
    return jsonify({"usuarios": us, "titulos": ts, "atores": ats, "nos": st["nos"], "arestas": st["arestas"]})


@app.get("/api/recomendar")
def recomendar():
    return rodar(Q_RECOMENDAR, id=request.args["id"])


@app.get("/api/tambem")
def tambem():
    return rodar(Q_TAMBEM, id=request.args["id"])


@app.get("/api/diretor")
def diretor():
    return rodar(Q_DIRETOR, id=request.args["id"])


@app.get("/api/caminho")
def caminho():
    a, b = request.args["a"], request.args["b"]
    if a == b:
        return jsonify({"query": "(mesmo ator escolhido)", "rows": [], "ms": 0})
    return rodar(Q_CAMINHO, a=a, b=b)


PAGINA = """<!doctype html><html lang="pt-br"><meta charset="utf-8"><title>Grafo de Recomendações</title>
<style>body{font-family:system-ui;max-width:900px;margin:20px auto;padding:0 12px;background:#0f1218;color:#e8e8e8}
h1{font-size:22px}section{background:#181d27;border-radius:8px;padding:14px;margin:14px 0}
select,button{padding:6px 10px;margin:4px;border-radius:6px;border:1px solid #444;background:#232a38;color:#fff}
button{background:#e50914;border:0;cursor:pointer}pre{background:#0b0d12;padding:8px;overflow:auto;font-size:12px;color:#9ad}
table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #333;padding:5px;text-align:left}small{color:#aaa}</style>
<h1>Plataforma de Streaming: Grafo de Recomendações (Neo4j)</h1><small id=st></small>
<section><b>1. Recomendação para um usuário</b> <small>(quem assistiu o que eu assisti também assistiu...)</small><br>
<select id=u></select><button onclick="ch('/api/recomendar?id='+v('u'),'r1')">Recomendar</button>
<button onclick="ch('/api/diretor?id='+v('u'),'r1')">Por diretores que ele já viu</button><div id=r1></div></section>
<section><b>2. Quem assistiu X também assistiu Y</b><br>
<select id=t></select><button onclick="ch('/api/tambem?id='+v('t'),'r2')">Buscar</button><div id=r2></div></section>
<section><b>3. Caminho de conexão entre dois atores</b><br>
<select id=a1></select><select id=a2></select><button onclick="ch('/api/caminho?a='+enc('a1')+'&b='+enc('a2'),'r3')">Achar caminho</button><div id=r3></div></section>
<script>
const v=i=>document.getElementById(i).value, enc=i=>encodeURIComponent(v(i));
function fill(id,l,f){document.getElementById(id).innerHTML=l.map(x=>{const [a,b]=f(x);return `<option value="${a}">${b}</option>`}).join('')}
async function init(){const o=await (await fetch('/api/opcoes')).json();
fill('u',o.usuarios,x=>[x.id,x.id+' - '+x.nome]);fill('t',o.titulos,x=>[x.id,x.nome]);
fill('a1',o.atores,x=>[x.nome,x.nome]);fill('a2',o.atores,x=>[x.nome,x.nome]);
document.getElementById('a2').selectedIndex=7;
document.getElementById('st').textContent=o.nos+' nós e '+o.arestas+' arestas no grafo'}
async function ch(url,el){const d=await (await fetch(url)).json();
const cols=d.rows.length?Object.keys(d.rows[0]):[];
const cell=x=>Array.isArray(x)?x.join(' → '):x;
document.getElementById(el).innerHTML='<pre>'+d.query+'</pre><small>'+d.ms+' ms</small><table><tr>'+cols.map(c=>'<th>'+c+'</th>').join('')+'</tr>'+
d.rows.map(r=>'<tr>'+cols.map(c=>'<td>'+cell(r[c])+'</td>').join('')+'</tr>').join('')+'</table>'}
init();</script></html>"""


@app.get("/")
def home():
    return Response(PAGINA, mimetype="text/html")


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000)
