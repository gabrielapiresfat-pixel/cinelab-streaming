// CineLab · versão online (GitHub Pages + Supabase)
//   Tema 1 (relacional): contas, planos, faturas e painel SQL ........ Supabase (PostgreSQL)
//   Tema 2 (grafos): recomendação "quem assistiu também assistiu" ..... dados gerados pelo grupo (dados/grafo.json)
//   Tema 3 (chave-valor): login, sessão, tokens, progresso ............ Supabase (porte das chaves do Redis)
//   Tema 4 (documentos): catálogo, busca e detalhes .................... dados gerados pelo grupo (dados/catalogo.json)
//   Tema 5 (séries temporais): telemetria do player e painel ........... Supabase (tabela de série temporal)

const $ = (id) => document.getElementById(id);
const CFG = window.CINELAB_CONFIG || {};
const DOCKER = CFG.modo === "docker";  // versão Docker: as mesmas chamadas vão para o gateway, que usa os bancos de verdade
// pares de cores dos cartazes (tons de cinema: veludo, sépia, petróleo, vinho, musgo)
const CORES = [["#2E3F66", "#121A2C"], ["#7A3B2E", "#2A1410"], ["#1F5A57", "#0B2221"], ["#6B2D4A", "#25101B"], ["#4F5B2C", "#1C2110"],
               ["#8A6A2F", "#2E220D"], ["#3D3466", "#16122A"], ["#5C3A24", "#21140C"], ["#2D5470", "#0F1E29"], ["#704040", "#281515"]];
const GENEROS = ["Ação", "Drama", "Comédia", "Ficção Científica", "Suspense", "Animação", "Terror", "Romance", "Aventura", "Crime"];
const UFS = ["SP", "MG", "RJ", "BA", "PR", "RS", "PE", "CE", "PA", "SC", "GO", "MA", "AM", "ES", "PB", "RN", "MT", "AL", "PI", "DF", "MS", "SE", "RO", "TO", "AC", "AP", "RR"];
const DEMO = { nome: "Demonstração", email: "demo@cinelab.com", senha: "teste123" };
const TIER = { 1: "basic", 2: "hd", 3: "4k" };
const QUALIDADE = { basic: { kbps: 2500, res: "720p" }, hd: { kbps: 5000, res: "1080p" }, "4k": { kbps: 15000, res: "4K" } };
const fmtR$ = (v) => Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const fmtN = (v) => Number(v || 0).toLocaleString("pt-BR");

let auth = null, conta = null, atual = null, tipoAtual = "", player = null, timerPainel = null;
let CATALOGO = [], PORSLUG = {}, GRAFO = null;

// ------------------------------------------------------------ utilitários
function corPar(t) { let h = 0; for (const c of String(t)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return CORES[h % CORES.length]; }
function cor(t) { return corPar(t)[0]; }
function cartaz(t, grande) {
  const [c1, c2] = corPar(t.titulo);
  const cartazReal = t.capa?.tipo === "cartaz";
  const arte = t.capa?.url ? `<img class="poster-img" src="${t.capa.url}" alt="" loading="lazy" decoding="async">` : CAPAS.ilustracao(t, c1, c2);
  return `<div class="poster ${t.video ? "classico" : ""} ${cartazReal ? "capa-cartaz" : ""}" style="--c1:${c1};--c2:${c2}">${arte}
    ${t.ano && !cartazReal ? `<span class="poster-ano">${esc(t.ano)}</span>` : ""}${t.video ? '<span class="poster-play" aria-hidden="true">▶</span>' : ""}
    ${cartazReal ? "" : `<span class="poster-titulo" ${grande ? 'style="font-size:30px"' : ""}>${esc(t.titulo)}</span>`}</div>`;
}
function esc(s) { return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
function guardar(k, v) { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
function ler(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
function status(tema, ok) { const el = $("st-" + tema); el.classList.toggle("ok", ok); el.classList.toggle("falha", !ok); }
function semAcento(s) { return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase(); }
function formatarTempo(seg) { const h = Math.floor(seg / 3600), m = Math.floor((seg % 3600) / 60), s = Math.floor(seg % 60); return h ? `${h}h${String(m).padStart(2, "0")}` : `${m}min${String(s).padStart(2, "0")}s`; }

// ------------------------------------------------------------ Supabase (RPC)
async function rpc(fn, args = {}) {
  if (!CFG.supabaseUrl || CFG.supabaseUrl.startsWith("COLOCAR")) throw new Error("Supabase não configurado");
  const r = await fetch(`${CFG.supabaseUrl}/rest/v1/rpc/${fn}`, {
    method: "POST",
    // chave publicável (sb_publishable_...) vai só no cabeçalho apikey; a chave anon antiga também vai como Bearer
    headers: CFG.supabaseKey.startsWith("sb_")
      ? { apikey: CFG.supabaseKey, "Content-Type": "application/json" }
      : { apikey: CFG.supabaseKey, Authorization: "Bearer " + CFG.supabaseKey, "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  const corpo = await r.json().catch(() => null);
  if (!r.ok) { const e = new Error((corpo && (corpo.message || corpo.hint)) || `Erro ${r.status}`); e.status = r.status; throw e; }
  return corpo;
}
// Rotas com sessão (Tema 3): renova o access token com o refresh token quando expira
async function rpcSessao(fn, args = {}, tentou = false) {
  try { return await rpc(fn, { p_token: auth.access_token, ...args }); }
  catch (e) {
    if (/Sessão expirada/.test(e.message) && !tentou && auth.refresh_token) {
      const novos = await rpc("t3_renovar", { p_refresh: auth.refresh_token });
      auth = { ...auth, ...novos }; guardar("cinelab-auth", auth);
      return rpcSessao(fn, args, true);
    }
    throw e;
  }
}

// ------------------------------------------------------------ Tema 4: catálogo (consultas sobre os documentos)
const T4 = {
  busca({ q, genero, tipo, limite = 20 } = {}) {
    let r = CATALOGO;
    if (genero) r = r.filter((d) => (d.generos || []).includes(genero));
    if (tipo) r = r.filter((d) => d.tipo === tipo);
    if (q) {
      const termos = semAcento(q).split(/\s+/).filter(Boolean);
      r = r.map((d) => {
        const texto = semAcento([d.titulo, d.sinopse, (d.elenco || []).map((p) => p.nome).join(" "), d.ficha_tecnica?.direcao, d.ficha_tecnica?.criador].join(" "));
        const titulo = semAcento(d.titulo);
        const pontos = termos.reduce((s, t) => s + (titulo.includes(t) ? 3 : texto.includes(t) ? 1 : 0), 0);
        return { d, pontos, todos: termos.every((t) => texto.includes(t)) };
      }).filter((x) => x.todos).sort((a, b) => b.pontos - a.pontos || (b.d.avaliacao?.media || 0) - (a.d.avaliacao?.media || 0)).map((x) => x.d);
    } else r = [...r].sort((a, b) => (b.avaliacao?.media || 0) - (a.avaliacao?.media || 0));
    return r.slice(0, limite);
  },
  titulo(slug) { return PORSLUG[slug] || null; },
};

// ------------------------------------------------------------ Tema 2: grafo (mesma lógica da consulta Cypher do grupo)
// MATCH (u)-[:ASSISTIU]->(:Titulo)<-[:ASSISTIU]-(o)-[:ASSISTIU]->(rec) WHERE o<>u AND NOT (u)-[:ASSISTIU]->(rec)
// RETURN rec, count(DISTINCT o) ORDER BY count DESC LIMIT 10
const T2 = {
  montar(g) {
    const porUsuario = new Map(), porTitulo = new Map();
    for (const [u, t] of g.views) {
      if (!porUsuario.has(u)) porUsuario.set(u, new Set()); porUsuario.get(u).add(t);
      if (!porTitulo.has(t)) porTitulo.set(t, new Set()); porTitulo.get(t).add(u);
    }
    return { ...g, porUsuario, porTitulo, titulosPorId: Object.fromEntries(g.titulos.map((t) => [t.id, t])) };
  },
  recomendar(uid) {
    const t0 = performance.now();
    const vistos = GRAFO.porUsuario.get(uid) || new Set();
    const vizinhos = new Set();
    vistos.forEach((t) => GRAFO.porTitulo.get(t).forEach((o) => { if (o !== uid) vizinhos.add(o); }));
    const contagem = new Map();
    vizinhos.forEach((o) => GRAFO.porUsuario.get(o).forEach((rec) => { if (!vistos.has(rec)) contagem.set(rec, (contagem.get(rec) || 0) + 1); }));
    const rows = [...contagem].sort((a, b) => b[1] - a[1]).slice(0, 10)
      .map(([id, n]) => ({ id, titulo: GRAFO.titulosPorId[id].nome, ano: GRAFO.titulosPorId[id].ano, usuarios_em_comum: n }));
    return { rows, ms: Math.round((performance.now() - t0) * 10) / 10 };
  },
};

// ------------------------------------------------------------ login e cadastro (Tema 3 + Tema 1)
let modoCadastro = false;
$("lg-uf").innerHTML = UFS.map((u) => `<option>${u}</option>`).join("");
$("btn-alternar").addEventListener("click", () => {
  modoCadastro = !modoCadastro;
  $("lg-nome").classList.toggle("oculto", !modoCadastro);
  $("lg-extra").classList.toggle("oculto", !modoCadastro);
  $("btn-entrar").textContent = modoCadastro ? "Criar conta" : "Entrar";
  $("btn-alternar").textContent = modoCadastro ? "Já tenho conta" : "Criar conta";
  $("lg-subtitulo").textContent = modoCadastro ? "Escolha seu plano e crie sua conta" : "Entre para assistir";
  $("lg-erro").textContent = "";
});
async function entrar(email, senha) {
  auth = await rpc("t3_entrar", { p_email: email, p_senha: senha });
  guardar("cinelab-auth", auth);
  await abrirApp();
}
$("form-login").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  $("lg-erro").textContent = "";
  const email = $("lg-email").value.trim(), senha = $("lg-senha").value;
  try {
    if (modoCadastro) await rpc("t3_cadastrar", { p_nome: $("lg-nome").value.trim(), p_email: email, p_senha: senha, p_plano: Number($("lg-plano").value), p_uf: $("lg-uf").value });
    await entrar(email, senha);
  } catch (e) { $("lg-erro").textContent = e.message === "Failed to fetch" ? "Sem conexão com o banco online. Tente de novo." : e.message; }
});
$("btn-demo").addEventListener("click", async () => {
  $("lg-erro").textContent = "";
  try { await entrar(DEMO.email, DEMO.senha); }
  catch (e) {
    try { await rpc("t3_cadastrar", { p_nome: DEMO.nome, p_email: DEMO.email, p_senha: DEMO.senha, p_plano: 3, p_uf: "SP" }); await entrar(DEMO.email, DEMO.senha); }
    catch (e2) { $("lg-erro").textContent = e2.message; }
  }
});
// atalhos das contas de teste: preenchem e-mail e senha
document.querySelectorAll(".contas-teste [data-email]").forEach((b) => b.addEventListener("click", () => {
  if (modoCadastro) $("btn-alternar").click();
  $("lg-email").value = b.dataset.email; $("lg-senha").value = "teste123"; $("lg-senha").focus();
}));
$("btn-sair").addEventListener("click", async () => {
  pararPlayer();
  try { await rpc("t3_sair", { p_token: auth.access_token }); } catch (e) {}
  auth = null; conta = null; guardar("cinelab-auth", null);
  $("tela-app").classList.add("oculto"); $("tela-login").classList.remove("oculto");
});

// ------------------------------------------------------------ navegação
function mostrar(secao) {
  ["catalogo", "conta", "paineis"].forEach((s) => $("secao-" + s).classList.toggle("oculto", s !== secao));
  clearInterval(timerPainel);
  if (secao !== "paineis" && window.LABORATORIO) LABORATORIO.limpar();
  if (secao === "conta") carregarConta();
  if (secao === "paineis") { carregarPaineis(); timerPainel = setInterval(carregarT5, 5000); }
  window.scrollTo({ top: 0 });
}
document.querySelectorAll(".topo nav a").forEach((a) => a.addEventListener("click", (ev) => {
  ev.preventDefault();
  document.querySelectorAll(".topo nav a").forEach((x) => x.classList.remove("ativo"));
  a.classList.add("ativo");
  if (a.dataset.secao) return mostrar(a.dataset.secao);
  tipoAtual = a.dataset.tipo; categoriaAtual = null; $("vista-inicio").classList.remove("oculto"); $("vista-categoria").classList.add("oculto");
  mostrar("catalogo"); carregarCatalogo();
}));
$("btn-ver-painel").addEventListener("click", () => document.querySelector('[data-secao="paineis"]').click());

// ------------------------------------------------------------ categorias (agrupam o catálogo do Tema 4)
const CATEGORIAS = [
  { id: "classicos", nome: "Clássicos", filtro: (d) => !!d.video, desc: "Filmes completos em domínio público" },
  { id: "acao", nome: "Ação", filtro: (d) => d.generos?.includes("Ação") },
  { id: "aventura", nome: "Aventura", filtro: (d) => d.generos?.includes("Aventura") },
  { id: "comedia", nome: "Comédia", filtro: (d) => d.generos?.includes("Comédia") },
  { id: "drama", nome: "Drama", filtro: (d) => d.generos?.includes("Drama") },
  { id: "terror", nome: "Terror", filtro: (d) => d.generos?.includes("Terror") },
  { id: "suspense", nome: "Suspense", filtro: (d) => d.generos?.includes("Suspense") },
  { id: "ficcao", nome: "Ficção científica", filtro: (d) => d.generos?.includes("Ficção Científica") },
  { id: "fantasia", nome: "Fantasia", filtro: (d) => d.generos?.includes("Fantasia") },
  { id: "romance", nome: "Romance", filtro: (d) => d.generos?.includes("Romance") },
  { id: "crime", nome: "Crime", filtro: (d) => d.generos?.includes("Crime") },
  { id: "animacao", nome: "Animação", filtro: (d) => d.generos?.includes("Animação") },
  { id: "musical", nome: "Musical", filtro: (d) => d.generos?.includes("Musical") },
  { id: "guerra", nome: "Guerra", filtro: (d) => d.generos?.includes("Guerra") },
  { id: "series", nome: "Séries", filtro: (d) => d.tipo === "serie" },
  { id: "documentarios", nome: "Documentários", filtro: (d) => d.tipo === "documentario" },
];
let categoriaAtual = null, catLimite = 48;
function itensCategoria(c) {
  return CATALOGO.filter(c.filtro).sort((a, b) => (!!b.video - !!a.video) || (b.avaliacao?.media || 0) - (a.avaliacao?.media || 0));
}
function montarCategorias() {
  const chips = [`<button class="chip-cat ${!categoriaAtual ? "ativo" : ""}" data-cat="">Todos</button>`]
    .concat(CATEGORIAS.map((c) => `<button class="chip-cat ${categoriaAtual === c.id ? "ativo" : ""}" data-cat="${c.id}">${esc(c.nome)}<span>${fmtN(CATALOGO.filter(c.filtro).length)}</span></button>`));
  $("categorias").innerHTML = chips.join("");
  $("categorias").querySelectorAll(".chip-cat").forEach((b) => b.addEventListener("click", () => abrirCategoria(b.dataset.cat || null)));
  $("tiles").innerHTML = CATEGORIAS.map((c) => {
    const [c1, c2] = corPar(c.nome + "!");
    return `<button class="tile ${c.id === "classicos" ? "tile-classicos" : ""}" data-cat="${c.id}" style="--c1:${c1};--c2:${c2}">
      <b>${esc(c.nome)}</b><span>${fmtN(CATALOGO.filter(c.filtro).length)} títulos</span></button>`;
  }).join("");
  $("tiles").querySelectorAll(".tile").forEach((b) => b.addEventListener("click", () => abrirCategoria(b.dataset.cat)));
}
function abrirCategoria(id) {
  categoriaAtual = id; catLimite = 48;
  montarCategorias();
  $("vista-inicio").classList.toggle("oculto", !!id);
  $("vista-categoria").classList.toggle("oculto", !id);
  if (id) { desenharCategoria(); $("vista-categoria").scrollIntoView({ behavior: "smooth", block: "start" }); }
  else $("destaque").scrollIntoView({ behavior: "smooth", block: "start" });
}
function desenharCategoria() {
  const c = CATEGORIAS.find((x) => x.id === categoriaAtual);
  const itens = itensCategoria(c);
  $("cat-titulo").textContent = c.nome;
  $("cat-info").textContent = `${fmtN(itens.length)} títulos${c.desc ? ". " + c.desc : ""}`;
  preencher("cat-grade", itens.slice(0, catLimite).map((t) => card({ ...t, legenda: legenda(t) }, () => abrirTitulo(t.slug))), "Nenhum título nesta categoria.");
  $("cat-mais").classList.toggle("oculto", itens.length <= catLimite);
}
$("cat-mais").addEventListener("click", () => { catLimite += 48; desenharCategoria(); });

// ------------------------------------------------------------ cards e catálogo
function card(item, aoClicar) {
  const el = document.createElement("button");
  el.type = "button"; el.className = "card";
  el.setAttribute("aria-label", item.titulo);
  el.innerHTML = cartaz(item) + `<span class="card-info"><small>${esc(item.legenda || "")}</small></span>`;
  el.addEventListener("click", aoClicar);
  return el;
}
function preencher(id, itens, vazio) {
  const alvo = $(id); alvo.innerHTML = "";
  if (!itens.length) { alvo.innerHTML = `<div class="vazio">${esc(vazio)}</div>`; return; }
  itens.forEach((i) => alvo.appendChild(i));
}
function legenda(t) {
  if (t.video) return `Filme completo, ${t.ficha_tecnica.duracao_min} min`;
  const tipo = { filme: "Filme", serie: "Série", documentario: "Documentário" }[t.tipo] || "";
  return `${tipo}${t.avaliacao?.media ? `, nota ${t.avaliacao.media.toFixed(1).replace(".", ",")}` : ""}`;
}
function carregarCatalogo() {
  montarCategorias();
  const classicos = CATALOGO.filter((d) => d.video && (!tipoAtual || d.tipo === tipoAtual));
  const topo = classicos.find((d) => d.slug.startsWith("dp-nosferatu")) || classicos[0] || T4.busca({ tipo: tipoAtual, limite: 1 })[0];
  if (topo) abrirTitulo(topo.slug, false);
  $("linha-dp").classList.toggle("oculto", !classicos.length);
  preencher("classicos", classicos.map((t) => card({ ...t, legenda: legenda(t) }, () => abrirTitulo(t.slug))), "");
  const box = $("linhas-genero"); box.innerHTML = "";
  for (const g of GENEROS) {
    const itens = T4.busca({ genero: g, tipo: tipoAtual, limite: 15 });
    if (!itens.length) continue;
    const sec = document.createElement("section");
    sec.className = "linha";
    const cat = CATEGORIAS.find((c) => c.id !== "classicos" && c.filtro({ generos: [g] }));
    sec.innerHTML = `<div class="linha-topo"><h2>${esc(g)}</h2>${cat ? `<button class="ver-tudo" data-cat="${cat.id}">Ver tudo</button>` : ""}</div><div class="cards"></div>`;
    sec.querySelector(".ver-tudo")?.addEventListener("click", () => abrirCategoria(cat.id));
    itens.forEach((t) => sec.querySelector(".cards").appendChild(card({ ...t, legenda: legenda(t) }, () => abrirTitulo(t.slug))));
    box.appendChild(sec);
  }
}
async function abrirTitulo(slug, rolar = true) {
  const t = T4.titulo(slug); if (!t) return;
  atual = t;
  const tipo = { filme: "Filme", serie: "Série", documentario: "Documentário" }[t.tipo] || t.tipo;
  const dur = t.ficha_tecnica?.duracao_min ? ` · ${t.ficha_tecnica.duracao_min} min` : "";
  const temps = t.temporadas ? ` · ${t.temporadas.length} temporada${t.temporadas.length > 1 ? "s" : ""}` : "";
  $("destaque").style.setProperty("--c1", corPar(t.titulo)[0]);
  $("d-poster").innerHTML = cartaz(t, true);
  $("d-titulo").textContent = t.titulo;
  $("d-meta").innerHTML = [tipo, t.ano, dur.replace(" · ", ""), temps.replace(" · ", ""), ...(t.generos || []), t.classificacao_indicativa === "L" ? "Livre" : t.classificacao_indicativa + " anos"]
    .filter(Boolean).map((x) => `<span>${esc(x)}</span>`).join("");
  $("d-sinopse").textContent = t.sinopse || "";
  $("d-selo").classList.toggle("oculto", !t.video);
  const dir = t.ficha_tecnica?.direcao || t.ficha_tecnica?.criador;
  $("d-extra").textContent = [
    t.titulo_original && t.titulo_original !== t.titulo && `Título original: ${t.titulo_original}`,
    t.elenco?.length && `Elenco: ${t.elenco.slice(0, 5).map((p) => p.nome).join(", ")}`,
    dir && `${t.ficha_tecnica.criador ? "Criação" : "Direção"}: ${dir}`,
    t.idiomas_audio && `Áudio: ${t.idiomas_audio.join(", ")}`,
    t.legendas?.length && `Legendas: ${t.legendas.join(", ")}`,
  ].filter(Boolean).join(". ");
  $("d-temporadas").innerHTML = (t.temporadas || []).map((s) => `<span>Temporada ${s.numero}: ${s.episodios.length} episódios</span>`).join("");
  $("d-progresso").textContent = "";
  if (rolar) window.scrollTo({ top: 0, behavior: "smooth" });
  try { const p = await rpcSessao("t3_progresso_de", { p_conteudo: t.slug }); if (p) $("d-progresso").textContent = `Você parou em ${formatarTempo(p.position)}`; } catch (e) {}
}
let atraso = null;
$("busca").addEventListener("input", () => { clearTimeout(atraso); atraso = setTimeout(() => {
  const q = $("busca").value.trim();
  if (q.length < 2) { $("linha-busca").classList.add("oculto"); return; }
  mostrar("catalogo");
  if (categoriaAtual) abrirCategoria(null);
  $("linha-busca").classList.remove("oculto");
  $("busca-titulo").textContent = `Resultados para "${q}"`;
  preencher("resultados", T4.busca({ q, limite: 20 }).map((t) => card({ ...t, legenda: legenda(t) }, () => abrirTitulo(t.slug))), "Nada encontrado.");
}, 250); });

// ------------------------------------------------------------ recomendações (Tema 2)
function carregarPerfis() {
  const sel = $("perfil-grafo");
  sel.innerHTML = GRAFO.usuarios.map((u) => `<option value="${esc(u.id)}">${esc(u.nome)} (${esc(u.id)})</option>`).join("");
  sel.selectedIndex = ((Number(auth.user_id) || 1) - 1) % GRAFO.usuarios.length;
  carregarRecomendados();
}
function carregarRecomendados() {
  const r = T2.recomendar($("perfil-grafo").value);
  preencher("recomendados", r.rows.map((x) => card({ ...(T4.titulo("grafo-" + x.id.toLowerCase()) || { titulo: x.titulo, ano: x.ano }), legenda: `${x.usuarios_em_comum} pessoas em comum` }, () => abrirTitulo("grafo-" + x.id.toLowerCase()))), "Sem recomendações.");
  $("rec-info").textContent = `Porque quem assistiu o que você viu também assistiu estes · ${fmtN(GRAFO.views.length)} arestas ASSISTIU percorridas em ${r.ms} ms`;
}
$("perfil-grafo").addEventListener("change", carregarRecomendados);

// ------------------------------------------------------------ continuar assistindo (Tema 3)
async function carregarContinuar() {
  try {
    const lista = await rpcSessao("t3_continuar");
    $("linha-continuar").classList.toggle("oculto", !lista.length);
    preencher("continuar", lista.map((p) => card({ ...(T4.titulo(p.content_id) || { titulo: p.content_id }), legenda: `Parou em ${formatarTempo(p.position)}` }, () => abrirTitulo(p.content_id))), "");
  } catch (e) { $("linha-continuar").classList.add("oculto"); }
}

// ------------------------------------------------------------ minha conta (Tema 1)
async function carregarConta() {
  try { conta = await rpcSessao("t1_minha_conta"); status("tema1", true); }
  catch (e) { status("tema1", false); $("conta-resumo").textContent = "Não deu para carregar a conta agora."; return; }
  $("conta-resumo").textContent = `${conta.nome}, conta nº ${conta.conta_id}, ${conta.uf}. Cliente desde ${new Date(conta.data_cadastro + "T12:00").toLocaleDateString("pt-BR")}`;
  $("conta-planos").innerHTML = conta.planos.map((p) => `
    <div class="plano-card ${p.plano_id === conta.plano.plano_id ? "atual" : ""}" data-plano="${p.plano_id}">
      <b>${esc(p.nome)}</b><div class="preco">${fmtR$(p.preco)}<span class="k">/mês</span></div>
      <span class="k">${esc(p.qualidade)}, ${p.telas} telas, ${p.anuncios ? "com anúncios" : "sem anúncios"}</span>
      <div class="k" style="margin-top:6px">${p.plano_id === conta.plano.plano_id ? "Plano atual" : "Mudar para este plano"}</div>
    </div>`).join("");
  document.querySelectorAll(".plano-card").forEach((el) => el.addEventListener("click", async () => {
    const id = Number(el.dataset.plano); if (id === conta.plano.plano_id) return;
    try { conta = await rpcSessao("t1_trocar_plano", { p_plano: id }); carregarConta(); } catch (e) { alertaConta(e.message); }
  }));
  $("conta-faturas").innerHTML = `<tr><th>Competência</th><th>Plano</th><th>Valor</th><th>Forma</th><th>Status</th></tr>` +
    conta.faturas.map((f) => `<tr><td>${new Date(f.competencia + "T12:00").toLocaleDateString("pt-BR", { month: "long", year: "numeric" })}</td><td>${esc(f.plano)}</td><td>${fmtR$(f.valor)}</td><td>${({ cartao_credito: "Cartão de crédito", cartao_debito: "Cartão de débito", pix: "Pix", boleto: "Boleto" })[f.forma_pagamento] || esc(f.forma_pagamento)}</td><td><span class="st st-${f.status}">${({ paga: "Paga", pendente: "Pendente", falhou: "Falhou" })[f.status]}</span></td></tr>`).join("");
}
function alertaConta(msg) { $("conta-resumo").textContent = msg; }
function tierAtual() { return conta ? conta.plano.plan_tier : "4k"; }

// ------------------------------------------------------------ painéis (Tema 1 e Tema 5)
function barrasH(id, itens, rotulo, valor, formato) {
  const max = Math.max(...itens.map(valor), 1);
  $(id).innerHTML = itens.map((x) => `<div class="item"><span>${esc(rotulo(x))}</span><div class="trilho"><div style="width:${(100 * valor(x) / max).toFixed(1)}%"></div></div><span class="valor">${formato(valor(x))}</span></div>`).join("");
}
function numeros(id, lista) { $(id).innerHTML = lista.map(([k, v]) => `<div class="numero"><span class="k">${esc(k)}</span><span class="v">${esc(v)}</span></div>`).join(""); }
let temaAberto = 1;
function montarAbas() {
  $("abas-temas").innerHTML = TEMAS.map((t) => `<button role="tab" class="aba ${t.id === temaAberto ? "ativa" : ""}" data-tema="${t.id}"><b>Tema ${t.id}</b><span>${esc(t.banco.split(" · ")[1])}</span></button>`).join("");
  document.querySelectorAll(".aba").forEach((b) => b.addEventListener("click", () => { temaAberto = Number(b.dataset.tema); montarAbas(); }));
  mostrarTema(TEMAS.find((t) => t.id === temaAberto));
}
async function mostrarTema(t) {
  const docExemplo = atual && !atual.slug.startsWith("grafo-") ? atual : CATALOGO.find((d) => d.video);
  const codigo = t.codigo ?? JSON.stringify(docExemplo, null, 2);
  const modelo = t.modelo ?? "título (documento)\n ├─ elenco[]            embutido\n ├─ generos[], idiomas_audio[], legendas[]\n ├─ temporadas[].episodios[]   (séries)\n ├─ ficha_tecnica {…}   muda conforme o tipo\n └─ video {…}           só nos filmes de domínio público";
  $("tema-conteudo").innerHTML = `
    <div class="tema-card">
      <div class="tema-cab">
        <div><h2>Tema ${t.id}: ${esc(t.nome)}</h2><p class="meta">${esc(t.banco.replace(" · ", ", "))}. Grupo: ${esc(t.grupo.replace("Grupo do Tema " + t.id, "a preencher"))}</p></div>
        <a class="link" href="https://github.com/gabrielapiresfat-pixel/cinelab-streaming/tree/main/${t.pasta}" target="_blank" rel="noopener">Ver o código no GitHub</a>
      </div>
      <p class="tema-resumo">${t.resumo}</p>
      <div class="numeros" id="tema-numeros"></div>
      <div class="grade">
        <div class="caixa"><h3>O que o grupo fez</h3><ul class="lista">${t.fez.map((x) => `<li>${x}</li>`).join("")}</ul></div>
        <div class="caixa"><h3>Como funciona por trás</h3>
          <div class="fluxo">${t.fluxo.map(([a, b]) => `<div><b>${esc(a)}</b><span>${esc(b)}</span></div>`).join('<i aria-hidden="true">→</i>')}</div>
          <p class="explica">${t.porTras}</p>
        </div>
        <div class="caixa"><h3>Modelo de dados</h3><pre class="codigo">${esc(modelo)}</pre></div>
        <div class="caixa"><h3>${esc(t.codigoTitulo)}</h3><pre class="codigo">${esc(codigo)}</pre></div>
      </div>
      <div class="caixa lab" id="tema-lab"></div>
      <div class="caixa online"><h3>${DOCKER ? "Na versão Docker" : "Na versão online"}</h3><p>${DOCKER && t.docker ? t.docker : t.online}</p></div>
    </div>`;
  try { LABORATORIO.montar(t.id, $("tema-lab")); } catch (e) { $("tema-lab").innerHTML = `<p class="erro">Não deu para abrir o laboratório: ${esc(e.message)}</p>`; }
  try { numeros("tema-numeros", await t.numeros()); } catch (e) { $("tema-numeros").innerHTML = ""; }
}

async function carregarPaineis() {
  montarAbas();
  carregarT5();
  try {
    const p = await rpc("t1_painel"); status("tema1", true);
    numeros("t1-numeros", [["Contas", fmtN(p.contas)], ["Faturas", fmtN(p.faturas)], ["Faturamento (pagas)", fmtR$(p.faturamento_total)], ["Cancelamentos", `${String(p.churn_pct).replace(".", ",")}%`]]);
    const max = Math.max(...p.mensal.map((m) => m.faturamento));
    $("t1-mensal").innerHTML = p.mensal.map((m) => `<div class="${m.mes.startsWith("2024-05") ? "marco" : ""}" style="height:${(100 * m.faturamento / max).toFixed(1)}%" title="${m.mes.slice(0, 7)}: ${fmtR$(m.faturamento)} · ticket ${fmtR$(m.ticket_medio)}"></div>`).join("");
    const nomes = { boleto: "Boleto", cartao_credito: "Cartão de crédito", cartao_debito: "Cartão de débito", pix: "Pix" };
    barrasH("t1-inad", p.inadimplencia, (x) => nomes[x.forma_pagamento], (x) => x.pct_nao_paga, (v) => `${String(v).replace(".", ",")}%`);
    barrasH("t1-plano", p.por_plano, (x) => x.plano, (x) => x.faturamento, fmtR$);
    barrasH("t1-uf", p.top_uf, (x) => x.uf, (x) => x.faturamento, fmtR$);
  } catch (e) { status("tema1", false); }
}
async function carregarT5() {
  try {
    const r = await rpc("t5_resumo"); status("tema5", true);
    numeros("t5-numeros", [["Eventos na última hora", fmtN(r.eventos_1h)], ["Sessões assistindo agora", fmtN(r.sessoes_ativas)], ["Retenção", "7 dias"]]);
    const mins = r.por_minuto || [];
    const max = Math.max(...mins.map((m) => m.bitrate_medio), 1);
    $("t5-minutos").innerHTML = mins.length ? mins.map((m) => `<div style="height:${(100 * m.bitrate_medio / max).toFixed(1)}%" title="${new Date(m.minuto).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}: ${fmtN(m.bitrate_medio)} kbps · ${m.eventos} eventos"></div>`).join("") : `<span class="vazio">Dê play em algum título para gerar telemetria.</span>`;
    $("t5-planos").innerHTML = `<tr><th>Plano</th><th>Bitrate médio</th><th>Buffer médio</th><th>Travamentos</th><th>Eventos</th></tr>` +
      (r.por_plano || []).map((x) => `<tr><td>${esc(x.plan_tier)}</td><td>${fmtN(x.bitrate_medio)} kbps</td><td>${String(x.buffer_medio).replace(".", ",")} s</td><td>${x.travamentos}</td><td>${fmtN(x.eventos)}</td></tr>`).join("");
  } catch (e) { status("tema5", false); }
}

// ------------------------------------------------------------ player (Tema 5 + Tema 3)
$("btn-play").addEventListener("click", async () => {
  if (!atual) return;
  pararPlayer();
  if (atual.video) return tocarVideo(atual);
  const duracao = (atual.ficha_tecnica?.duracao_min || atual.temporadas?.[0]?.episodios?.[0]?.duracao_min || 45) * 60;
  let posicao = 0;
  try { const p = await rpcSessao("t3_progresso_de", { p_conteudo: atual.slug }); if (p) posicao = p.position; } catch (e) {}
  if (posicao >= duracao) posicao = 0;
  player = { slug: atual.slug, duracao, posicao, eventos: 0, buffer: 12, pausado: false, timer: null };
  $("player").classList.remove("oculto");
  $("p-titulo").textContent = `Assistindo: ${atual.titulo}`;
  $("p-sessao").textContent = auth.session_id;
  $("p-plano").textContent = conta ? conta.plano.nome : "";
  $("btn-pausar").textContent = "Pausar";
  $("btn-pausar").classList.remove("oculto");
  $("tela-video").innerHTML = "<span>&#9654;</span>";
  $("player").scrollIntoView({ behavior: "smooth", block: "start" });
  $("p-fonte").textContent = "Simulação: este título do catálogo não tem arquivo de vídeo. Os clássicos em domínio público tocam de verdade.";
  player.timer = setInterval(tick, 1000); tick();
});

// Filme de domínio público: vídeo real. A telemetria (Tema 5) é medida no próprio elemento <video>.
async function tocarVideo(t) {
  let posicao = 0;
  try { const p = await rpcSessao("t3_progresso_de", { p_conteudo: t.slug }); if (p) posicao = p.position; } catch (e) {}
  if (posicao >= t.video.duracao_s - 30) posicao = 0;
  const v = document.createElement("video");
  v.controls = true; v.preload = "auto"; v.playsInline = true;
  v.innerHTML = `<source src="${t.video.webm_480p}" type="video/webm">` + (t.video.mp4_360p ? `<source src="${t.video.mp4_360p}" type="video/mp4">` : "");
  player = { slug: t.slug, duracao: t.video.duracao_s, posicao, eventos: 0, buffer: 0, pausado: false, timer: null, video: v,
             bytes: 0, quadros: 0, inicioTravada: null, rebuffer: 0, anuncio: null };
  $("player").classList.remove("oculto");
  $("p-titulo").textContent = `Assistindo: ${t.titulo} (${t.ano})`;
  $("p-sessao").textContent = auth.session_id;
  $("p-plano").textContent = conta ? conta.plano.nome : "";
  $("btn-pausar").classList.add("oculto");
  $("player").scrollIntoView({ behavior: "smooth", block: "start" });
  $("p-fonte").innerHTML = `${esc(t.titulo_original)} · ${esc(t.video.licenca)} · vídeo do <a class="link" href="${t.video.pagina}" target="_blank" rel="noopener">${esc(t.video.fonte)}</a>`;
  const tela = $("tela-video"); tela.innerHTML = ""; tela.classList.add("com-video");
  // o vídeo começa a carregar já (inclusive durante o anúncio)
  let anuncioAtivo = tierAtual() === "basic";
  let pronto = false;
  const comecar = () => {
    if (anuncioAtivo || !pronto || !player || player.video !== v) return;
    v.play().catch(() => {  // navegador bloqueou o play automático: pede um clique
      if (tela.querySelector(".comecar")) return;
      const b = document.createElement("button"); b.className = "btn comecar"; b.textContent = "▶ Começar o filme";
      b.onclick = () => { b.remove(); v.play(); }; tela.appendChild(b);
    });
  };
  v.addEventListener("loadedmetadata", () => { if (posicao > 0) v.currentTime = posicao; pronto = true; comecar(); });
  tela.appendChild(v);
  // Plano com anúncios (Tema 1): 5 s de anúncio antes do filme
  if (anuncioAtivo) {
    const ad = document.createElement("div"); ad.className = "anuncio";
    tela.appendChild(ad);
    for (let s = 5; s > 0; s--) { if (!player || player.video !== v) return; ad.innerHTML = `<b>Anúncio</b><span>Seu plano tem anúncios. O filme começa em ${s} s.</span>`; await new Promise((r) => setTimeout(r, 1000)); }
    if (!player || player.video !== v) return;
    ad.remove(); anuncioAtivo = false; comecar();
  }
  v.addEventListener("waiting", () => { if (player && !player.inicioTravada) player.inicioTravada = performance.now(); });
  v.addEventListener("playing", () => {
    if (player?.inicioTravada) { player.rebuffer += Math.round(performance.now() - player.inicioTravada); player.inicioTravada = null; }
  });
  v.addEventListener("pause", () => { if (player && !v.ended) { salvarProgresso(); enviarTelemetria("paused", 0, 0, v.videoHeight ? v.videoHeight + "p" : "480p"); } });
  v.addEventListener("ended", () => { salvarProgresso(); enviarTelemetria("stopped", 0, 0); });
  v.addEventListener("error", () => { $("p-res").textContent = "Erro ao carregar"; });
  player.timer = setInterval(tickVideo, 1000);
}

function tickVideo() {
  const p = player; if (!p || !p.video) return;
  const v = p.video;
  p.posicao = v.currentTime;
  // buffer à frente da posição atual
  let ahead = 0;
  for (let i = 0; i < v.buffered.length; i++) if (v.buffered.start(i) <= v.currentTime && v.buffered.end(i) >= v.currentTime) ahead = v.buffered.end(i) - v.currentTime;
  p.buffer = ahead;
  // bitrate real decodificado (Chrome/Edge); nos outros navegadores, estimativa do arquivo 480p
  const bytes = (v.webkitVideoDecodedByteCount || 0) + (v.webkitAudioDecodedByteCount || 0);
  const kbps = bytes && p.bytes ? Math.max(0, Math.round((bytes - p.bytes) * 8 / 1000)) : (v.paused ? 0 : 1100);
  p.bytes = bytes;
  const q = v.getVideoPlaybackQuality ? v.getVideoPlaybackQuality() : null;
  const perdidos = q ? q.droppedVideoFrames - p.quadros : 0; if (q) p.quadros = q.droppedVideoFrames;
  const travado = !!p.inicioTravada || (v.readyState < 3 && !v.paused);
  const res = v.videoHeight ? `${v.videoHeight}p` : "-";
  $("p-barra").style.width = `${(100 * v.currentTime / (v.duration || p.duracao)).toFixed(1)}%`;
  $("p-bitrate").textContent = v.paused ? "pausado" : `${fmtN(kbps)} kbps`;
  $("p-buffer").textContent = `${ahead.toFixed(1).replace(".", ",")} s`;
  $("p-res").textContent = travado ? "Carregando…" : res;
  if (v.paused || v.ended) return;
  const reb = p.rebuffer; p.rebuffer = 0;
  enviarTelemetria(travado ? "buffering" : "playing", kbps, reb, res, Math.max(0, perdidos));
  if (p.eventos % 5 === 0) salvarProgresso();
}
$("btn-pausar").addEventListener("click", () => {
  if (!player) return;
  player.pausado = !player.pausado;
  $("btn-pausar").textContent = player.pausado ? "Continuar" : "Pausar";
  enviarTelemetria(player.pausado ? "paused" : "playing", QUALIDADE[tierAtual()].kbps, 0);
});
$("btn-parar").addEventListener("click", pararPlayer);
function pararPlayer() {
  if (!player) return;
  clearInterval(player.timer);
  if (player.video) { player.posicao = player.video.currentTime; player.video.pause(); }
  salvarProgresso(); enviarTelemetria("stopped", 0, 0);
  if (player.video) { player.video.removeAttribute("src"); player.video.querySelectorAll("source").forEach((s) => s.remove()); player.video.load(); }
  player = null;
  $("tela-video").innerHTML = "<span>&#9654;</span>"; $("tela-video").classList.remove("com-video");
  $("player").classList.add("oculto"); carregarContinuar();
}
function tick() {
  if (!player || player.pausado) return;
  const q = QUALIDADE[tierAtual()];
  const queda = Math.random() < 0.08;
  player.buffer = Math.max(0, Math.min(30, player.buffer + (queda ? -6 : 1.2) + (Math.random() - 0.5)));
  const travou = player.buffer < 2;
  const kbps = Math.round(q.kbps * (travou ? 0.35 : 0.8 + Math.random() * 0.25));
  const res = travou ? "480p" : (kbps < q.kbps * 0.85 && q.res === "4K" ? "1080p" : q.res);
  if (!travou) player.posicao = Math.min(player.duracao, player.posicao + 30); // 1 s da demo = 30 s de conteúdo
  $("p-barra").style.width = `${(100 * player.posicao / player.duracao).toFixed(1)}%`;
  $("p-bitrate").textContent = `${fmtN(kbps)} kbps`;
  $("p-buffer").textContent = `${player.buffer.toFixed(1).replace(".", ",")} s`;
  $("p-res").textContent = travou ? "Carregando…" : res;
  enviarTelemetria(travou ? "buffering" : "playing", kbps, travou ? 800 : 0, res);
  if (player.eventos % 5 === 0) salvarProgresso();
  if (player.posicao >= player.duracao) { salvarProgresso(); clearInterval(player.timer); $("p-res").textContent = "Fim"; }
}
function enviarTelemetria(estado, kbps, rebufferMs, res, perdidos) {
  if (!player) return;
  player.eventos++;
  const p = {
    session_id: auth.session_id, user_id: `user-${auth.user_id}`, media_id: player.slug, plan_tier: tierAtual(),
    device: "web", network: "wifi", cdn_node: "edge-sp", bitrate_kbps: kbps, buffer_health_s: Number(player.buffer.toFixed(1)),
    rebuffer_ms: rebufferMs, dropped_frames: perdidos ?? (rebufferMs ? 3 : 0), latency_ms: 20 + Math.round(Math.random() * 15),
    resolution: res || (player.video ? "480p" : QUALIDADE[tierAtual()].res), status: estado,
  };
  rpcSessao("t5_registrar", { p })
    .then(() => { status("tema5", true); if (player) $("p-eventos").textContent = `${player.eventos} eventos gravados na série temporal (Tema 5)`; })
    .catch(() => { status("tema5", false); $("p-eventos").textContent = "Telemetria não enviada (sem conexão)"; });
}
function salvarProgresso() {
  if (!player) return;
  rpcSessao("t3_salvar_progresso", { p_conteudo: player.slug, p_posicao: Math.round(player.posicao) }).catch(() => status("tema3", false));
}

// ------------------------------------------------------------ início
async function carregarDados() {
  const [cat, gr] = await Promise.all(DOCKER
    ? [rpc("t4_catalogo").catch(() => []), rpc("t2_grafo").catch(() => null)]  // MongoDB e Neo4j
    : [fetch("dados/catalogo.json?v=20261203d").then((r) => r.json()).catch(() => []),
       fetch("dados/grafo.json?v=20261203d").then((r) => r.json()).catch(() => null)]);
  CATALOGO = cat; PORSLUG = Object.fromEntries(cat.map((d) => [d.slug, d]));
  status("tema4", cat.length > 0);
  if (gr) { GRAFO = T2.montar(gr); status("tema2", true); } else status("tema2", false);
}
async function abrirApp() {
  $("tela-login").classList.add("oculto");
  $("tela-app").classList.remove("oculto");
  $("usuario").textContent = auth.nome || auth.email;
  status("tema3", true);
  carregarCatalogo();
  if (GRAFO) carregarPerfis();
  carregarContinuar();
  try { conta = await rpcSessao("t1_minha_conta"); status("tema1", true); } catch (e) { status("tema1", false); }
  rpc("t5_resumo").then(() => status("tema5", true)).catch(() => status("tema5", false));
}
function aplicarModo() {
  if (!DOCKER) return;
  const ferramentas = [["Adminer (Tema 1)", 8083], ["Neo4j Browser (Tema 2)", 7474], ["Redis Commander (Tema 3)", 8082],
                       ["Mongo Express (Tema 4)", 8081], ["Grafana (Tema 5)", 3006]];
  const host = location.hostname || "localhost";
  $("rodape-versao").innerHTML = "Versão Docker · ver os bancos: " + ferramentas.map(([n, p]) =>
    `<a class="link" href="http://${host}:${p}" target="_blank" rel="noopener">${n}</a>`).join(" · ");
  $("dica-contas").textContent = "Clique numa conta para preencher. Todas as 44.869 contas do Tema 1 entram com essa senha, com até 3 anos de faturas.";
  $("nota-painel-t1").textContent = "Calculado ao vivo pelo PostgreSQL do Docker sobre a base completa do Tema 1 (500 mil faturas), mais as contas criadas aqui.";
}
(async function iniciar() {
  aplicarModo();
  await carregarDados();
  const salvo = ler("cinelab-auth");
  if (!salvo) return;
  auth = salvo;
  try { await rpcSessao("t3_validar"); await abrirApp(); }
  catch (e) { auth = null; guardar("cinelab-auth", null); }
})();
