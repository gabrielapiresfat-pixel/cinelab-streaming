// "Ver na prática": um laboratório por tema, dentro da aba Painéis.
//  Tema 1: consultas SQL reais no PostgreSQL (Supabase), com plano de execução e testes de integridade
//  Tema 2: o grafo desenhado (recomendação, vizinhança de um título, caminho entre atores)
//  Tema 3: as chaves da sua sessão como no Redis, com TTL correndo
//  Tema 4: consultas no formato do MongoDB sobre os documentos do catálogo
//  Tema 5: os pontos de telemetria que o seu player gravou, ao vivo
(function () {
  const LAB = {};
  let timerLab = null;
  const limpar = () => { clearInterval(timerLab); timerLab = null; };

  function tabela(linhas) {
    if (!linhas || !linhas.length) return `<p class="k">Nenhuma linha.</p>`;
    const cols = Object.keys(linhas[0]);
    return `<div class="lab-tabela"><table class="tabela"><tr>${cols.map((c) => `<th>${esc(c)}</th>`).join("")}</tr>${linhas
      .map((l) => `<tr>${cols.map((c) => `<td>${esc(typeof l[c] === "object" && l[c] !== null ? JSON.stringify(l[c]) : l[c])}</td>`).join("")}</tr>`).join("")}</table></div>`;
  }

  // ------------------------------------------------------------------ Tema 1: SQL no PostgreSQL
  const CONSULTAS_T1 = [
    ["q1_mensal", "Q1 · Faturamento mensal em 2025"],
    ["q2_plano", "Q2 · Faturamento por plano (JOIN)"],
    ["q3_inadimplencia", "Q3 · Inadimplência por forma de pagamento"],
    ["q4_uf", "Q4 · Top 10 estados (JOIN com contas)"],
    ["q5_churn", "Cancelamentos por plano"],
    ["q6_reajuste", "Histórico de preços (reajuste de mai/2024)"],
    ["q7_assinante", "Faturas de uma assinante (3 tabelas)"],
    ["i1_duplicada", "Integridade: fatura duplicada no mês"],
    ["i2_status", "Integridade: status inválido"],
    ["i3_orfa", "Integridade: fatura de conta que não existe"],
  ];
  LAB[1] = (el) => {
    el.innerHTML = `<div class="lab-cab"><h3>Ver na prática: consultas no PostgreSQL</h3><span class="tag">${DOCKER ? "roda de verdade no PostgreSQL do Docker, sobre as 500 mil faturas" : "roda de verdade no banco do Supabase"}</span></div>
      <div class="lab-duas">
        <div class="lab-lista">${CONSULTAS_T1.map(([id, nome], i) => `<button class="lab-op ${i === 0 ? "ativo" : ""} ${id.startsWith("i") ? "integ" : ""}" data-q="${id}">${esc(nome)}</button>`).join("")}</div>
        <div class="lab-saida">
          <div class="lab-acoes"><button class="btn pequeno" id="t1-rodar">Executar no PostgreSQL</button>
            <label class="lab-check"><input type="checkbox" id="t1-plano"> mostrar o plano de execução (EXPLAIN ANALYZE)</label></div>
          <div id="t1-res"><p class="k">Escolha uma consulta e clique em executar. O SQL aparece aqui junto com o resultado e o tempo que o banco levou.</p></div>
        </div>
      </div>`;
    let atualQ = "q1_mensal";
    el.querySelectorAll(".lab-op").forEach((b) => b.addEventListener("click", () => {
      el.querySelectorAll(".lab-op").forEach((x) => x.classList.remove("ativo")); b.classList.add("ativo"); atualQ = b.dataset.q; rodar();
    }));
    async function rodar() {
      const res = el.querySelector("#t1-res");
      res.innerHTML = `<p class="k">Executando…</p>`;
      try {
        const r = await rpc("t1_executar", { p_nome: atualQ, p_explicar: el.querySelector("#t1-plano").checked });
        if (r.recusado) {
          res.innerHTML = `<pre class="codigo">${esc(r.sql)}</pre>
            <div class="lab-recusado"><b>O banco recusou o comando e nada foi gravado</b><code>${esc(r.erro)}</code></div>`;
          return;
        }
        res.innerHTML = `<pre class="codigo">${esc(r.sql)};</pre>
          <p class="lab-meta">${fmtN(r.linhas.length)} linhas em <b>${String(r.ms).replace(".", ",")} ms</b>, calculadas pelo PostgreSQL</p>${tabela(r.linhas)}
          ${r.plano ? `<h4 class="lab-sub">Plano de execução</h4><pre class="codigo">${esc(r.plano)}</pre>` : ""}`;
      } catch (e) { res.innerHTML = `<p class="erro">Não deu para falar com o banco agora: ${esc(e.message)}</p>`; }
    }
    el.querySelector("#t1-rodar").addEventListener("click", rodar);
    rodar();
  };

  // ------------------------------------------------------------------ Tema 2: o grafo desenhado
  const CORES_NO = { Usuario: "#7FC4C0", Titulo: "#F2B544", Ator: "#E98A6F", Diretor: "#C9B6E4", Genero: "#A7C97A" };
  LAB[2] = (el) => {
    const usuarios = GRAFO.usuarios, titulos = [...GRAFO.titulos].sort((a, b) => a.nome.localeCompare(b.nome));
    const atores = [...new Set(GRAFO.titulos.flatMap((t) => t.atores))].sort();
    el.innerHTML = `<div class="lab-cab"><h3>Ver na prática: o grafo</h3><span class="tag">os mesmos nós e arestas do Neo4j do grupo</span></div>
      <div class="lab-modos">
        <button class="lab-op ativo" data-m="rec">Recomendação para um usuário</button>
        <button class="lab-op" data-m="tit">Tudo ligado a um título</button>
        <button class="lab-op" data-m="cam">Caminho entre dois atores</button>
      </div>
      <div class="lab-controles" id="g-ctrl"></div>
      <div class="lab-grafo-area">
        <svg id="g-svg" class="lab-grafo" role="img" aria-label="Desenho do grafo"></svg>
        <div class="lab-lado"><div class="lab-legenda">${Object.entries(CORES_NO).map(([k, c]) => `<span><i style="background:${c}"></i>${k}</span>`).join("")}</div>
          <pre class="codigo" id="g-cypher"></pre><div id="g-info" class="lab-info"></div></div>
      </div>
      <p class="k">Arraste os nós para reorganizar. Os círculos com borda dourada são o resultado da consulta.</p>`;
    let modo = "rec";
    const ctrl = el.querySelector("#g-ctrl");
    function controles() {
      if (modo === "rec") ctrl.innerHTML = `<select id="g-u">${usuarios.map((u, i) => `<option value="${u.id}" ${i === ((Number(auth.user_id) || 1) - 1) % usuarios.length ? "selected" : ""}>${esc(u.nome)} (${u.id})</option>`).join("")}</select>`;
      if (modo === "tit") ctrl.innerHTML = `<select id="g-t">${titulos.map((t) => `<option value="${t.id}">${esc(t.nome)}</option>`).join("")}</select>`;
      if (modo === "cam") ctrl.innerHTML = `<select id="g-a1">${atores.map((a, i) => `<option ${i === 0 ? "selected" : ""}>${esc(a)}</option>`).join("")}</select> <span class="k">até</span>
        <select id="g-a2">${atores.map((a, i) => `<option ${i === atores.length - 1 ? "selected" : ""}>${esc(a)}</option>`).join("")}</select>`;
      ctrl.querySelectorAll("select").forEach((s) => s.addEventListener("change", desenhar));
      desenhar();
    }
    el.querySelectorAll("[data-m]").forEach((b) => b.addEventListener("click", () => {
      el.querySelectorAll("[data-m]").forEach((x) => x.classList.remove("ativo")); b.classList.add("ativo"); modo = b.dataset.m; controles();
    }));

    function montar() {
      const nos = new Map(), arestas = [];
      const no = (id, tipo, nome, destaque) => { if (!nos.has(id)) nos.set(id, { id, tipo, nome, destaque: !!destaque }); else if (destaque) nos.get(id).destaque = true; return id; };
      const ar = (a, b, rot) => arestas.push({ source: a, target: b, rot });
      const T = GRAFO.titulosPorId;
      if (modo === "rec") {
        const uid = ctrl.querySelector("#g-u").value;
        const t0 = performance.now(); const r = T2.recomendar(uid); const ms = performance.now() - t0;
        const vistos = [...(GRAFO.porUsuario.get(uid) || [])];
        const nome = (usuarios.find((u) => u.id === uid) || {}).nome || uid;
        no(uid, "Usuario", nome);
        vistos.slice(0, 12).forEach((t) => { no(t, "Titulo", T[t].nome); ar(uid, t, "ASSISTIU"); });
        const top = r.rows.slice(0, 5).map((x) => x.id);
        // vizinhos que mais assistiram as recomendações e também títulos em comum
        const viz = new Map();
        vistos.forEach((t) => GRAFO.porTitulo.get(t).forEach((o) => { if (o !== uid) viz.set(o, (viz.get(o) || 0) + 1); }));
        const melhores = [...viz].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([o]) => o);
        melhores.forEach((o) => {
          no(o, "Usuario", o);
          const vo = GRAFO.porUsuario.get(o);
          vistos.slice(0, 12).filter((t) => vo.has(t)).slice(0, 2).forEach((t) => ar(o, t, "ASSISTIU"));
          top.filter((t) => vo.has(t)).forEach((t) => { no(t, "Titulo", T[t].nome, true); ar(o, t, "ASSISTIU"); });
        });
        top.forEach((t) => { no(t, "Titulo", T[t].nome, true); ar(uid, t, "RECOMENDADO"); });
        el.querySelector("#g-cypher").textContent = `MATCH (u:Usuario {id:'${uid}'})-[:ASSISTIU]->(:Titulo)
      <-[:ASSISTIU]-(o:Usuario)-[:ASSISTIU]->(rec:Titulo)
WHERE o <> u AND NOT (u)-[:ASSISTIU]->(rec)
RETURN rec.nome, count(DISTINCT o) AS em_comum
ORDER BY em_comum DESC LIMIT 5`;
        el.querySelector("#g-info").innerHTML = `<b>Resultado</b>${tabela(r.rows.slice(0, 5).map((x) => ({ titulo: x.titulo, pessoas_em_comum: x.usuarios_em_comum })))}
          <p class="k">${fmtN(GRAFO.views.length)} arestas percorridas em ${ms.toFixed(1).replace(".", ",")} ms. O desenho mostra 12 títulos do usuário e os 8 vizinhos mais parecidos.</p>`;
      }
      if (modo === "tit") {
        const tid = ctrl.querySelector("#g-t").value, t = T[tid];
        no(tid, "Titulo", t.nome, true);
        no("d:" + t.diretor, "Diretor", t.diretor); ar("d:" + t.diretor, tid, "DIRIGIU");
        t.atores.forEach((a) => { no("a:" + a, "Ator", a); ar("a:" + a, tid, "ATUOU_EM"); });
        t.generos.forEach((g) => { no("g:" + g, "Genero", g); ar(tid, "g:" + g, "PERTENCE_A"); });
        const quem = [...GRAFO.porTitulo.get(tid)];
        quem.slice(0, 14).forEach((u) => { no(u, "Usuario", u); ar(u, tid, "ASSISTIU"); });
        el.querySelector("#g-cypher").textContent = `MATCH (t:Titulo {id:'${tid}'})-[r]-(x)
RETURN t, r, x`;
        el.querySelector("#g-info").innerHTML = `<b>${esc(t.nome)}</b><p class="k">${t.tipo}, ${t.ano}. Dirigido por ${esc(t.diretor)}, ${t.atores.length} atores, ${t.generos.length} gênero(s) e ${fmtN(quem.length)} pessoas assistiram (o desenho mostra 14).</p>`;
      }
      if (modo === "cam") {
        const a1 = ctrl.querySelector("#g-a1").value, a2 = ctrl.querySelector("#g-a2").value;
        // busca em largura no grafo Ator — Titulo (o que o shortestPath faz)
        const vizinhos = (n) => n.startsWith("a:") ? GRAFO.titulos.filter((t) => t.atores.includes(n.slice(2))).map((t) => t.id) : T[n].atores.map((a) => "a:" + a);
        const ini = "a:" + a1, fim = "a:" + a2, ant = new Map([[ini, null]]), fila = [ini];
        const t0 = performance.now();
        while (fila.length && !ant.has(fim)) { const n = fila.shift(); for (const v of vizinhos(n)) if (!ant.has(v)) { ant.set(v, n); fila.push(v); } }
        const ms = performance.now() - t0;
        const caminho = []; if (ant.has(fim)) { let n = fim; while (n) { caminho.unshift(n); n = ant.get(n); } }
        caminho.forEach((n, i) => { no(n, n.startsWith("a:") ? "Ator" : "Titulo", n.startsWith("a:") ? n.slice(2) : T[n].nome, true); if (i) ar(n.startsWith("a:") ? n : caminho[i - 1], n.startsWith("a:") ? caminho[i - 1] : n, "ATUOU_EM"); });
        el.querySelector("#g-cypher").textContent = `MATCH (a:Ator {nome:'${a1}'}), (b:Ator {nome:'${a2}'})
MATCH p = shortestPath((a)-[:ATUOU_EM*..10]-(b))
RETURN p, length(p) AS saltos`;
        el.querySelector("#g-info").innerHTML = caminho.length
          ? `<b>${caminho.length - 1} saltos</b><p class="k">${caminho.map((n) => esc(n.startsWith("a:") ? n.slice(2) : T[n].nome)).join(" → ")}</p><p class="k">Busca em largura em ${ms.toFixed(1).replace(".", ",")} ms.</p>`
          : `<p class="k">Não existe caminho entre esses dois atores.</p>`;
      }
      return { nos: [...nos.values()], arestas };
    }

    let sim = null;
    function desenhar() {
      const { nos, arestas } = montar();
      const svg = d3.select(el.querySelector("#g-svg"));
      const w = el.querySelector("#g-svg").clientWidth || 700, h = 460;
      svg.attr("viewBox", `0 0 ${w} ${h}`).selectAll("*").remove();
      if (sim) sim.stop();
      svg.append("defs").append("marker").attr("id", "seta").attr("viewBox", "0 -4 8 8").attr("refX", 18).attr("markerWidth", 7).attr("markerHeight", 7).attr("orient", "auto")
        .append("path").attr("d", "M0,-4L8,0L0,4").attr("fill", "#4A6078");
      const linha = svg.append("g").selectAll("line").data(arestas).join("line").attr("class", "g-aresta").attr("marker-end", "url(#seta)");
      const rotulo = svg.append("g").selectAll("text").data(arestas.length <= 12 ? arestas : []).join("text").attr("class", "g-rot").text((d) => d.rot);
      linha.filter((d) => d.rot === "RECOMENDADO").attr("class", "g-aresta g-rec");
      const grupo = svg.append("g").selectAll("g").data(nos).join("g").attr("class", "g-no").call(d3.drag()
        .on("start", (ev, d) => { if (!ev.active) sim.alphaTarget(.3).restart(); d.fx = d.x; d.fy = d.y; })
        .on("drag", (ev, d) => { d.fx = ev.x; d.fy = ev.y; })
        .on("end", (ev, d) => { if (!ev.active) sim.alphaTarget(0); d.fx = null; d.fy = null; }));
      grupo.append("circle").attr("r", (d) => d.tipo === "Titulo" ? 13 : d.tipo === "Usuario" ? 10 : 9).attr("fill", (d) => CORES_NO[d.tipo])
        .attr("stroke", (d) => d.destaque ? "#F2B544" : "#0E1621").attr("stroke-width", (d) => d.destaque ? 4 : 2);
      grupo.append("text").attr("dy", 26).attr("text-anchor", "middle").attr("class", "g-nome").text((d) => d.nome.length > 22 ? d.nome.slice(0, 21) + "…" : d.nome);
      grupo.append("title").text((d) => `${d.tipo}: ${d.nome}`);
      sim = d3.forceSimulation(nos).force("link", d3.forceLink(arestas).id((d) => d.id).distance((d) => d.rot === "ASSISTIU" ? 120 : 95))
        .force("carga", d3.forceManyBody().strength(-260)).force("centro", d3.forceCenter(w / 2, h / 2)).force("colisao", d3.forceCollide(30))
        .on("tick", () => {
          nos.forEach((d) => { d.x = Math.max(20, Math.min(w - 20, d.x)); d.y = Math.max(20, Math.min(h - 30, d.y)); });
          linha.attr("x1", (d) => d.source.x).attr("y1", (d) => d.source.y).attr("x2", (d) => d.target.x).attr("y2", (d) => d.target.y);
          rotulo.attr("x", (d) => (d.source.x + d.target.x) / 2).attr("y", (d) => (d.source.y + d.target.y) / 2);
          grupo.attr("transform", (d) => `translate(${d.x},${d.y})`);
        });
    }
    controles();
  };

  // ------------------------------------------------------------------ Tema 3: chaves com TTL
  LAB[3] = (el) => {
    el.innerHTML = `<div class="lab-cab"><h3>Ver na prática: as chaves da sua sessão</h3><span class="tag">${DOCKER ? "as chaves reais no Redis, com o TTL correndo" : "como estariam no Redis, com o TTL correndo"}</span></div>
      <div class="lab-acoes"><button class="btn pequeno" id="t3-renovar">Renovar o access token</button><button class="btn2 pequeno" id="t3-atualizar">Atualizar</button>
        <span class="k">Dê play em um clássico e volte aqui: aparecem as chaves <code>progress</code> e <code>continue</code>.</span></div>
      <div id="t3-chaves"><p class="k">Carregando…</p></div>
      <div id="t3-log" class="lab-info"></div>`;
    let chaves = [];
    const fmtTtl = (s) => s == null ? "sem expiração" : s >= 86400 ? `${Math.floor(s / 86400)} d ${Math.floor((s % 86400) / 3600)} h` : s >= 60 ? `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s` : `${s} s`;
    const comando = (k) => ({ string: `GET ${k.chave}`, set: `SMEMBERS ${k.chave}`, hash: `HGETALL ${k.chave}`, zset: `ZREVRANGE ${k.chave} 0 9` })[k.tipo];
    function render() {
      el.querySelector("#t3-chaves").innerHTML = `<div class="lab-tabela"><table class="tabela chaves"><tr><th>Chave</th><th>Tipo</th><th>Valor</th><th>TTL</th><th>Comando no Redis</th></tr>${chaves.map((k) =>
        `<tr><td><code>${esc(k.chave)}</code></td><td>${esc(k.tipo)}</td><td>${esc(k.valor)}</td><td class="${k.ttl != null && k.ttl < 120 ? "ttl-baixo" : ""}">${fmtTtl(k.ttl)}</td><td><code class="k">${esc(comando(k))}</code></td></tr>`).join("")}</table></div>`;
    }
    async function carregar() {
      try { chaves = (await rpcSessao("t3_inspecionar")).chaves || []; render(); }
      catch (e) { el.querySelector("#t3-chaves").innerHTML = `<p class="erro">${esc(e.message)}</p>`; }
    }
    el.querySelector("#t3-atualizar").addEventListener("click", carregar);
    el.querySelector("#t3-renovar").addEventListener("click", async () => {
      const antes = String(auth.access_token).slice(0, 10);
      const novos = await rpc("t3_renovar", { p_refresh: auth.refresh_token });
      auth = { ...auth, ...novos }; guardar("cinelab-auth", auth);
      el.querySelector("#t3-log").innerHTML = `<p class="k">O refresh token antigo foi apagado e a sessão ganhou um par novo de tokens: <code>access:${esc(antes)}…</code> segue até expirar, e <code>access:${esc(String(novos.access_token).slice(0, 10))}…</code> começa com TTL de 15 min.</p>`;
      carregar();
    });
    carregar();
    timerLab = setInterval(() => { chaves.forEach((k) => { if (k.ttl != null && k.ttl > 0) k.ttl--; }); render(); }, 1000);
  };

  // ------------------------------------------------------------------ Tema 4: consultas no formato do MongoDB
  const temIdx = (campo) => ["slug", "generos", "tipo", "ano", "idiomas_audio", "legendas"].includes(campo);
  const CONSULTAS_T4 = [
    { nome: "Detalhes de um título (índice único)", shell: `db.titulos.findOne({ slug: "dp-nosferatu-eine-symphonie-des-grauens-1922" })`,
      indice: "uq_slug (IXSCAN)", rodar: () => { const d = CATALOGO.find((x) => x.slug === "dp-nosferatu-eine-symphonie-des-grauens-1922"); return { docs: d ? [d] : [], examinados: 1 }; } },
    { nome: "Terror antes de 1930 (multikey + intervalo)", shell: `db.titulos.find({ generos: "Terror", ano: { $lt: 1930 } }, { titulo: 1, ano: 1, generos: 1 })`,
      indice: "idx_generos (IXSCAN multikey)", rodar: () => { const ix = CATALOGO.filter((d) => d.generos?.includes("Terror")); return { docs: ix.filter((d) => d.ano < 1930).map(({ titulo, ano, generos }) => ({ titulo, ano, generos })), examinados: ix.length }; } },
    { nome: "Só quem tem o campo video (esquema flexível)", shell: `db.titulos.find({ video: { $exists: true } }, { titulo: 1, "video.fonte": 1, "video.duracao_s": 1 })`,
      indice: "sem índice (COLLSCAN)", rodar: () => ({ docs: CATALOGO.filter((d) => d.video).map((d) => ({ titulo: d.titulo, video: { fonte: d.video.fonte, duracao_s: d.video.duracao_s } })), examinados: CATALOGO.length }) },
    { nome: "Séries com 3 temporadas ou mais (array aninhado)", shell: `db.titulos.find({ tipo: "serie", "temporadas.2": { $exists: true } }, { titulo: 1, "temporadas.numero": 1 })`,
      indice: "idx_tipo_genero_ano (IXSCAN pelo prefixo tipo)", rodar: () => { const ix = CATALOGO.filter((d) => d.tipo === "serie"); return { docs: ix.filter((d) => (d.temporadas || []).length >= 3).map((d) => ({ titulo: d.titulo, temporadas: d.temporadas.map((t) => ({ numero: t.numero })) })), examinados: ix.length }; } },
    { nome: "Busca textual (índice de texto)", shell: `db.titulos.find({ $text: { $search: "Chaplin vagabundo" } }, { titulo: 1, score: { $meta: "textScore" } })`,
      indice: "txt_catalogo (TEXT)", rodar: () => ({ docs: T4.busca({ q: "Chaplin vagabundo", limite: 10 }).map((d) => ({ titulo: d.titulo, ano: d.ano })), examinados: T4.busca({ q: "Chaplin vagabundo", limite: 999 }).length }) },
    { nome: "Títulos por gênero (aggregate)", shell: `db.titulos.aggregate([
  { $unwind: "$generos" },
  { $group: { _id: "$generos", total: { $sum: 1 } } },
  { $sort: { total: -1 } }
])`, indice: "pipeline sobre toda a coleção", rodar: () => {
      const m = new Map(); CATALOGO.forEach((d) => (d.generos || []).forEach((g) => m.set(g, (m.get(g) || 0) + 1)));
      return { docs: [...m].sort((a, b) => b[1] - a[1]).map(([g, n]) => ({ _id: g, total: n })), examinados: CATALOGO.length }; } },
    { nome: "Campos presentes em quantos documentos", shell: `db.titulos.aggregate([
  { $project: { campos: { $objectToArray: "$$ROOT" } } },
  { $unwind: "$campos" },
  { $group: { _id: "$campos.k", documentos: { $sum: 1 } } },
  { $sort: { documentos: -1 } }
])`, indice: "pipeline sobre toda a coleção", rodar: () => {
      const m = new Map(); CATALOGO.forEach((d) => Object.keys(d).forEach((k) => m.set(k, (m.get(k) || 0) + 1)));
      return { docs: [...m].sort((a, b) => b[1] - a[1]).map(([k, n]) => ({ _id: k, documentos: n })), examinados: CATALOGO.length }; } },
  ];
  LAB[4] = (el) => {
    el.innerHTML = `<div class="lab-cab"><h3>Ver na prática: consultas no catálogo de documentos</h3><span class="tag">${DOCKER ? "roda de verdade no MongoDB, com o explain do plano" : `mesma consulta do mongosh, sobre os ${fmtN(CATALOGO.length)} documentos`}</span></div>
      <div class="lab-duas"><div class="lab-lista">${CONSULTAS_T4.map((q, i) => `<button class="lab-op ${i === 0 ? "ativo" : ""}" data-i="${i}">${esc(q.nome)}</button>`).join("")}</div>
      <div class="lab-saida" id="t4-res"></div></div>
      <p class="k">${DOCKER ? "A consulta roda no MongoDB do Docker; os documentos também aparecem no Mongo Express (porta 8081)." : "Na versão online o catálogo fica no navegador, então a consulta é executada aqui sobre os mesmos documentos. Na versão completa (pasta <code>sistema/</code>) ela roda no MongoDB, e dá para ver os documentos no Mongo Express."}</p>`;
    async function rodar(i) {
      const q = CONSULTAS_T4[i]; let r, ms, indice = q.indice;
      if (DOCKER) {
        try {
          const m = await rpc("t4_consulta", { p_i: i });
          r = { docs: m.docs, examinados: m.examinados ?? "—", total: m.total }; ms = m.ms; if (m.indice) indice = m.indice;
        } catch (e) { el.querySelector("#t4-res").innerHTML = `<p class="erro">Não deu para falar com o MongoDB: ${esc(e.message)}</p>`; return; }
      } else { const t0 = performance.now(); r = q.rodar(); ms = performance.now() - t0; }
      const total = r.total ?? r.docs.length;
      el.querySelector("#t4-res").innerHTML = `<pre class="codigo">${esc(q.shell)}</pre>
        <div class="numeros mini"><div class="numero"><span class="k">Documentos retornados</span><span class="v">${fmtN(total)}</span></div>
          <div class="numero"><span class="k">Documentos examinados</span><span class="v">${typeof r.examinados === "number" ? fmtN(r.examinados) : esc(r.examinados)}</span></div>
          <div class="numero"><span class="k">${DOCKER ? "Plano do MongoDB (explain)" : "Como o MongoDB acharia"}</span><span class="v pequeno-v">${esc(indice)}</span></div>
          <div class="numero"><span class="k">Tempo</span><span class="v">${Number(ms).toFixed(1).replace(".", ",")} ms</span></div></div>
        <pre class="codigo">${esc(JSON.stringify(r.docs.slice(0, 4), null, 2))}${total > 4 ? `\n… e mais ${total - 4}` : ""}</pre>`;
    }
    el.querySelectorAll(".lab-op").forEach((b) => b.addEventListener("click", () => { el.querySelectorAll(".lab-op").forEach((x) => x.classList.remove("ativo")); b.classList.add("ativo"); rodar(Number(b.dataset.i)); }));
    rodar(0);
  };

  // ------------------------------------------------------------------ Tema 5: pontos ao vivo
  LAB[5] = (el) => {
    el.innerHTML = `<div class="lab-cab"><h3>Ver na prática: a série temporal do seu player</h3><span class="tag">atualiza a cada 5 s</span></div>
      <div id="t5-lab"><p class="k">Carregando…</p></div>`;
    async function carregar() {
      let pts;
      try { pts = await rpcSessao("t5_pontos", { p_limite: 90 }); } catch (e) { el.querySelector("#t5-lab").innerHTML = `<p class="erro">${esc(e.message)}</p>`; return; }
      if (!pts.length) { el.querySelector("#t5-lab").innerHTML = `<p class="k">Você ainda não gravou nenhum ponto. Dê play em um clássico por alguns segundos e volte aqui.</p>`; return; }
      const w = 760, h = 180, max = Math.max(...pts.map((p) => p.bitrate_kbps || 0), 1), maxB = Math.max(...pts.map((p) => p.buffer_health_s || 0), 1);
      const x = (i) => 30 + i * ((w - 40) / Math.max(pts.length - 1, 1));
      const linhaB = pts.map((p, i) => `${x(i)},${h - 20 - (p.bitrate_kbps / max) * (h - 40)}`).join(" ");
      const linhaBuf = pts.map((p, i) => `${x(i)},${h - 20 - (p.buffer_health_s / maxB) * (h - 40)}`).join(" ");
      const travas = pts.map((p, i) => p.status === "buffering" ? `<line x1="${x(i)}" x2="${x(i)}" y1="10" y2="${h - 20}" stroke="#F08A7E" stroke-width="2" opacity=".6"/>` : "").join("");
      const ultimo = pts[pts.length - 1];
      const linhaProto = pts.slice(-6).map((p) => `stream_metrics,session_id=${String(p.session_id).slice(0, 8)},media_id=${p.media_id},plan_tier=${p.plan_tier},resolution=${p.resolution},status=${p.status} bitrate_kbps=${p.bitrate_kbps},buffer_health_s=${p.buffer_health_s},rebuffer_ms=${p.rebuffer_ms}i,dropped_frames=${p.dropped_frames}i ${new Date(p.ts).getTime()}000000`).join("\n");
      el.querySelector("#t5-lab").innerHTML = `
        <div class="numeros mini"><div class="numero"><span class="k">Pontos mostrados</span><span class="v">${fmtN(pts.length)}</span></div>
          <div class="numero"><span class="k">Último bitrate</span><span class="v">${fmtN(ultimo.bitrate_kbps)} kbps</span></div>
          <div class="numero"><span class="k">Último buffer</span><span class="v">${String(ultimo.buffer_health_s).replace(".", ",")} s</span></div>
          <div class="numero"><span class="k">Travamentos</span><span class="v">${pts.filter((p) => p.status === "buffering").length}</span></div></div>
        <svg viewBox="0 0 ${w} ${h}" class="lab-serie" role="img" aria-label="Bitrate e buffer ao longo do tempo">
          ${travas}<polyline points="${linhaB}" fill="none" stroke="#F2B544" stroke-width="2.5"/><polyline points="${linhaBuf}" fill="none" stroke="#7FC4C0" stroke-width="2" stroke-dasharray="5 4"/>
          <text x="30" y="14" class="g-rot">bitrate (dourado) · buffer (verde) · travamento (vermelho)</text></svg>
        <h4 class="lab-sub">Os últimos pontos no formato que o InfluxDB grava (line protocol)</h4><pre class="codigo">${esc(linhaProto)}</pre>`;
    }
    carregar(); timerLab = setInterval(carregar, 5000);
  };

  window.LABORATORIO = { montar: (id, el) => { limpar(); LAB[id](el); }, limpar };
})();
