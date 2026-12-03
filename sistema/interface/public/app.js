// CineLab: interface do Sistema 2 (Streaming).
// Cada tema é acessado pelo proxy da interface em /api/temaN/...
//   Tema 1 (relacional): plano da conta (por enquanto escolhido na tela)
//   Tema 2 (grafos):     recomendações           -> /api/tema2/api/recomendar
//   Tema 3 (chave-valor): login, sessão, progresso -> /api/tema3/auth, /playback
//   Tema 4 (documentos): catálogo e detalhes      -> /api/tema4/busca, /titulos
//   Tema 5 (séries temporais): telemetria do player -> /api/tema5/api/v1/telemetry

const $ = (id) => document.getElementById(id);
const CORES = ["#3C3489", "#712B13", "#085041", "#0C447C", "#633806", "#4B1528", "#27500A", "#444441", "#72243E", "#04342C"];
const GENEROS = ["Ação", "Drama", "Comédia", "Ficção Científica", "Suspense", "Animação", "Terror", "Romance"];
const DEMO = { name: "Demonstração", email: "demo@cinelab.com", password: "demo123" };

let auth = null;          // resposta do login do Tema 3
let atual = null;         // título aberto no destaque
let tipoAtual = "";       // filtro do menu (filme / serie / documentario)
let player = null;        // estado do player
let FILMES = [];          // filmes de domínio público (filmes.json), também importados no MongoDB do Tema 4

// ---------------------------------------------------------------- utilitários
function cor(texto) {
  let h = 0;
  for (const c of String(texto)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return CORES[h % CORES.length];
}
function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function guardar(chave, valor) {
  try { valor === null ? sessionStorage.removeItem(chave) : sessionStorage.setItem(chave, JSON.stringify(valor)); } catch (e) { /* sem storage */ }
}
function ler(chave) {
  try { return JSON.parse(sessionStorage.getItem(chave)); } catch (e) { return null; }
}
function status(tema, ok) {
  const el = $("st-" + tema);
  el.classList.toggle("ok", ok);
  el.classList.toggle("falha", !ok);
  el.title = ok ? "No ar" : "Fora do ar";
}

async function api(tema, caminho, opcoes = {}) {
  const resp = await fetch(`/api/${tema}/${caminho}`, {
    ...opcoes,
    headers: { "Content-Type": "application/json", ...(opcoes.headers || {}) },
  });
  let corpo = null;
  try { corpo = await resp.json(); } catch (e) { /* resposta sem JSON */ }
  if (!resp.ok) {
    const erro = new Error((corpo && (corpo.error || corpo.detail)) || `Erro ${resp.status}`);
    erro.status = resp.status;
    throw erro;
  }
  return corpo;
}

// Tema 3: rotas protegidas usam o access token e renovam com o refresh token
async function api3(caminho, opcoes = {}, tentou = false) {
  try {
    const r = await api("tema3", caminho, { ...opcoes, headers: { Authorization: "Bearer " + auth.access_token } });
    return r.data;
  } catch (e) {
    if (e.status === 401 && !tentou && auth.refresh_token) {
      const r = await api("tema3", "tokens/refresh", { method: "POST", body: JSON.stringify({ refresh_token: auth.refresh_token }) });
      auth = { ...auth, ...r.data };
      guardar("auth", auth);
      return api3(caminho, opcoes, true);
    }
    throw e;
  }
}

// ---------------------------------------------------------------- login (Tema 3)
async function entrar(email, senha) {
  const r = await api("tema3", "auth/login", { method: "POST", body: JSON.stringify({ email, password: senha }) });
  auth = { ...r.data, email };
  guardar("auth", auth);
  abrirApp();
}
async function cadastrar(nome, email, senha) {
  await api("tema3", "auth/register", { method: "POST", body: JSON.stringify({ name: nome || email.split("@")[0], email, password: senha }) });
  await entrar(email, senha);
}

$("form-login").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  $("lg-erro").textContent = "";
  try { await entrar($("lg-email").value.trim(), $("lg-senha").value); }
  catch (e) { $("lg-erro").textContent = e.status === 401 ? "E-mail ou senha inválidos." : "Não deu para falar com o Tema 3. Ele está no ar?"; }
});
$("btn-cadastrar").addEventListener("click", async () => {
  $("lg-erro").textContent = "";
  const email = $("lg-email").value.trim(), senha = $("lg-senha").value;
  if (!email || senha.length < 6) { $("lg-erro").textContent = "Preencha e-mail e uma senha de 6 caracteres ou mais."; return; }
  try { await cadastrar($("lg-nome").value.trim(), email, senha); }
  catch (e) { $("lg-erro").textContent = e.message; }
});
$("btn-demo").addEventListener("click", async () => {
  $("lg-erro").textContent = "";
  try { await entrar(DEMO.email, DEMO.password); }
  catch (e) {
    try { await cadastrar(DEMO.name, DEMO.email, DEMO.password); }
    catch (e2) { $("lg-erro").textContent = "Não deu para falar com o Tema 3. Ele está no ar?"; }
  }
});
$("btn-sair").addEventListener("click", async () => {
  pararPlayer();
  try { await api3("auth/logout", { method: "POST" }); } catch (e) { /* já expirada */ }
  auth = null;
  guardar("auth", null);
  $("tela-app").classList.add("oculto");
  $("tela-login").classList.remove("oculto");
});

// ---------------------------------------------------------------- cards
function card(item, aoClicar) {
  const el = document.createElement("div");
  el.className = "card";
  el.style.background = cor(item.titulo);
  el.innerHTML = `<b>${esc(item.titulo)}</b><small>${esc(item.legenda || "")}</small>`;
  el.addEventListener("click", aoClicar);
  return el;
}
function preencher(id, itens, vazio) {
  const alvo = $(id);
  alvo.innerHTML = "";
  if (!itens.length) { alvo.innerHTML = `<div class="vazio">${esc(vazio)}</div>`; return; }
  itens.forEach((i) => alvo.appendChild(i));
}
function legendaCatalogo(t) {
  if (t.video) return `▶ Filme completo · ${t.ano} · ${t.ficha_tecnica.duracao_min} min`;
  const tipo = { filme: "Filme", serie: "Série", documentario: "Documentário" }[t.tipo] || "";
  const nota = t.avaliacao?.media ? ` · ★ ${t.avaliacao.media.toFixed(1)}` : "";
  return `${tipo} · ${t.ano || ""}${nota}`;
}

// ---------------------------------------------------------------- catálogo (Tema 4)
async function carregarCatalogo() {
  const filtro = tipoAtual ? `&tipo=${tipoAtual}` : "";
  const box = $("linhas-genero");
  box.innerHTML = "";
  const classicos = FILMES.filter((d) => !tipoAtual || d.tipo === tipoAtual);
  preencher("classicos", classicos.map((t) => card({ titulo: t.titulo, legenda: legendaCatalogo(t) }, () => abrirTitulo(t.slug))), "");
  $("linha-dp").classList.toggle("oculto", !classicos.length);
  try {
    const topo = await api("tema4", `busca?limite=1${filtro}`);
    const destaque = classicos.find((d) => d.slug.startsWith("dp-nosferatu")) || classicos[0] || topo.itens[0];
    if (destaque) abrirTitulo(destaque.slug);
    status("tema4", true);
  } catch (e) {
    status("tema4", false);
    $("d-titulo").textContent = "Catálogo indisponível";
    $("d-meta").textContent = "Suba o Tema 4 (MongoDB) para ver os títulos.";
    return;
  }
  for (const g of GENEROS) {
    const sec = document.createElement("section");
    sec.className = "linha";
    sec.innerHTML = `<div class="linha-topo"><h2>${esc(g)}</h2><span class="tag">Tema 4 · catálogo (MongoDB)</span></div><div class="cards"></div>`;
    box.appendChild(sec);
    api("tema4", `busca?genero=${encodeURIComponent(g)}&limite=15${filtro}`).then((r) => {
      const alvo = sec.querySelector(".cards");
      r.itens.forEach((t) => alvo.appendChild(card({ titulo: t.titulo, legenda: legendaCatalogo(t) }, () => abrirTitulo(t.slug))));
      if (!r.itens.length) sec.remove();
    }).catch(() => sec.remove());
  }
}

async function abrirTitulo(slug) {
  let t;
  try { t = await api("tema4", `titulos/${encodeURIComponent(slug)}`); }
  catch (e) { t = FILMES.find((f) => f.slug === slug); if (!t) return; }
  atual = t;
  const tipo = { filme: "Filme", serie: "Série", documentario: "Documentário" }[t.tipo] || t.tipo;
  const dur = t.ficha_tecnica?.duracao_min ? ` · ${t.ficha_tecnica.duracao_min} min` : "";
  const temps = t.temporadas ? ` · ${t.temporadas.length} temporada${t.temporadas.length > 1 ? "s" : ""}` : "";
  $("destaque").style.background = cor(t.titulo);
  $("d-titulo").textContent = t.titulo;
  $("d-meta").textContent = `${tipo} · ${t.ano}${dur}${temps} · ${(t.generos || []).join(", ")} · ${t.classificacao_indicativa === "L" ? "Livre" : (t.classificacao_indicativa || "") + "+"}`;
  $("d-sinopse").textContent = t.sinopse || "";
  $("d-selo").classList.toggle("oculto", !t.video);
  const elenco = (t.elenco || []).slice(0, 5).map((p) => p.nome).join(", ");
  const direcao = t.ficha_tecnica?.direcao || t.ficha_tecnica?.criador;
  $("d-extra").textContent = [
    elenco && `Elenco: ${elenco}`,
    direcao && `${t.ficha_tecnica.criador ? "Criação" : "Direção"}: ${direcao}`,
    t.idiomas_audio && `Áudio: ${t.idiomas_audio.join(", ")}`,
    t.legendas?.length && `Legendas: ${t.legendas.join(", ")}`,
  ].filter(Boolean).join(" · ");
  $("d-temporadas").innerHTML = (t.temporadas || []).map((s) => `<span>T${s.numero} · ${s.episodios.length} episódios</span>`).join("");
  $("d-progresso").textContent = "";
  window.scrollTo({ top: 0, behavior: "smooth" });
  try {
    const p = await api3(`playback/${encodeURIComponent(t.slug)}`);
    $("d-progresso").textContent = `Você parou em ${formatarTempo(p.position)}`;
  } catch (e) { /* ainda não assistiu */ }
}

// Card vindo do grafo: procura o mesmo título no catálogo do Tema 4
async function abrirPorNome(nome, ano) {
  try {
    const r = await api("tema4", `busca?q=${encodeURIComponent(nome)}&limite=1`);
    if (r.itens[0]) return abrirTitulo(r.itens[0].slug);
  } catch (e) { /* catálogo fora do ar */ }
  atual = { slug: "grafo-" + nome.toLowerCase().replace(/\W+/g, "-"), titulo: nome, ficha_tecnica: { duracao_min: 100 } };
  $("destaque").style.background = cor(nome);
  $("d-titulo").textContent = nome;
  $("d-meta").textContent = `${ano || ""} · título do grafo de recomendações (Tema 2)`;
  $("d-sinopse").textContent = "";
  $("d-extra").textContent = "";
  $("d-temporadas").innerHTML = "";
  $("d-progresso").textContent = "";
  window.scrollTo({ top: 0, behavior: "smooth" });
}

// ---------------------------------------------------------------- busca e menu
let atrasoBusca = null;
$("busca").addEventListener("input", () => {
  clearTimeout(atrasoBusca);
  atrasoBusca = setTimeout(buscar, 350);
});
async function buscar() {
  const q = $("busca").value.trim();
  if (q.length < 2) { $("linha-busca").classList.add("oculto"); return; }
  $("linha-busca").classList.remove("oculto");
  $("busca-titulo").textContent = `Resultados para "${q}"`;
  try {
    const r = await api("tema4", `busca?q=${encodeURIComponent(q)}&limite=20`);
    preencher("resultados", r.itens.map((t) => card({ titulo: t.titulo, legenda: legendaCatalogo(t) }, () => abrirTitulo(t.slug))), "Nada encontrado.");
  } catch (e) { preencher("resultados", [], "Catálogo indisponível."); }
}
document.querySelectorAll(".topo nav a").forEach((a) => a.addEventListener("click", (ev) => {
  ev.preventDefault();
  document.querySelectorAll(".topo nav a").forEach((x) => x.classList.remove("ativo"));
  a.classList.add("ativo");
  tipoAtual = a.dataset.tipo;
  carregarCatalogo();
}));

// ---------------------------------------------------------------- recomendações (Tema 2)
async function carregarPerfis() {
  try {
    const o = await api("tema2", "api/opcoes");
    status("tema2", true);
    const sel = $("perfil-grafo");
    sel.innerHTML = o.usuarios.map((u) => `<option value="${esc(u.id)}">${esc(u.nome)} (${esc(u.id)})</option>`).join("");
    // liga o usuário logado (Tema 3) a um perfil do grafo
    const idx = ((Number(auth.user_id) || 1) - 1) % o.usuarios.length;
    sel.selectedIndex = idx;
    carregarRecomendados();
  } catch (e) {
    status("tema2", false);
    preencher("recomendados", [], "Recomendações indisponíveis. Suba o Tema 2 (Neo4j).");
  }
}
async function carregarRecomendados() {
  try {
    const r = await api("tema2", `api/recomendar?id=${encodeURIComponent($("perfil-grafo").value)}`);
    preencher("recomendados", r.rows.map((x) => card(
      { titulo: x.titulo, legenda: `${x.ano || ""} · ${x.usuarios_em_comum} em comum` },
      () => abrirPorNome(x.titulo, x.ano))), "Sem recomendações para este perfil.");
    $("rec-info").textContent = `Porque quem assistiu o que você viu também assistiu estes · consulta Cypher em ${r.ms} ms`;
  } catch (e) { preencher("recomendados", [], "Recomendações indisponíveis."); }
}
$("perfil-grafo").addEventListener("change", carregarRecomendados);

// ---------------------------------------------------------------- continuar assistindo (Tema 3)
async function carregarContinuar() {
  try {
    const lista = (await api3("playback/continue")).filter(Boolean);
    status("tema3", true);
    $("linha-continuar").classList.toggle("oculto", !lista.length);
    const cards = await Promise.all(lista.map(async (p) => {
      let titulo = p.content_id;
      try { titulo = (await api("tema4", `titulos/${encodeURIComponent(p.content_id)}`)).titulo; } catch (e) { /* sem catálogo */ }
      return card({ titulo, legenda: `Parou em ${formatarTempo(p.position)}` }, () => abrirTitulo(p.content_id));
    }));
    preencher("continuar", cards, "");
  } catch (e) { $("linha-continuar").classList.add("oculto"); }
}

// ---------------------------------------------------------------- player (Tema 5 + Tema 3)
function formatarTempo(seg) {
  const h = Math.floor(seg / 3600), m = Math.floor((seg % 3600) / 60), s = Math.floor(seg % 60);
  return h ? `${h}h${String(m).padStart(2, "0")}` : `${m}min${String(s).padStart(2, "0")}s`;
}
const PLANOS = { basic: { kbps: 2500, res: "720p" }, hd: { kbps: 5000, res: "1080p" }, "4k": { kbps: 15000, res: "4K" } };

$("btn-play").addEventListener("click", async () => {
  if (!atual) return;
  pararPlayer();
  if (atual.video) return tocarVideo(atual);
  $("tela-video").innerHTML = "<span>&#9654;</span>";
  $("p-fonte").textContent = "Simulação: este título não tem arquivo de vídeo. Os clássicos em domínio público tocam de verdade.";
  $("btn-pausar").classList.remove("oculto");
  const duracao = (atual.ficha_tecnica?.duracao_min || atual.temporadas?.[0]?.episodios?.[0]?.duracao_min || 45) * 60;
  let posicao = 0;
  try { posicao = (await api3(`playback/${encodeURIComponent(atual.slug)}`)).position; } catch (e) { /* começa do zero */ }
  if (posicao >= duracao) posicao = 0;
  player = { slug: atual.slug, duracao, posicao, eventos: 0, buffer: 12, pausado: false, timer: null };
  $("player").classList.remove("oculto");
  $("p-titulo").textContent = `Assistindo: ${atual.titulo}`;
  $("p-sessao").textContent = auth.session_id;
  $("btn-pausar").textContent = "Pausar";
  player.timer = setInterval(tick, 1000);
  tick();
});
$("btn-pausar").addEventListener("click", () => {
  if (!player) return;
  player.pausado = !player.pausado;
  $("btn-pausar").textContent = player.pausado ? "Continuar" : "Pausar";
  enviarTelemetria(player.pausado ? "paused" : "playing", PLANOS[$("plano").value].kbps, 0);
});
$("btn-parar").addEventListener("click", pararPlayer);

function pararPlayer() {
  if (!player) return;
  clearInterval(player.timer);
  if (player.video) { player.posicao = player.video.currentTime; player.video.pause(); }
  salvarProgresso();
  enviarTelemetria("stopped", 0, 0);
  if (player.video) { player.video.querySelectorAll("source").forEach((x) => x.remove()); player.video.load(); }
  $("tela-video").innerHTML = "<span>&#9654;</span>"; $("tela-video").classList.remove("com-video");
  player = null;
  $("player").classList.add("oculto");
  carregarContinuar();
}

function tick() {
  if (!player || player.pausado) return;
  const plano = PLANOS[$("plano").value];
  // simula a rede: às vezes o buffer esvazia e o player trava (rebuffer)
  const queda = Math.random() < 0.08;
  player.buffer = Math.max(0, Math.min(30, player.buffer + (queda ? -6 : 1.2) + (Math.random() - 0.5)));
  const travou = player.buffer < 2;
  const kbps = Math.round(plano.kbps * (travou ? 0.35 : 0.8 + Math.random() * 0.25));
  const res = travou ? "480p" : (kbps < plano.kbps * 0.85 && plano.res === "4K" ? "1080p" : plano.res);
  if (!travou) player.posicao = Math.min(player.duracao, player.posicao + 30); // cada segundo da demo avança 30 s do conteúdo

  $("p-barra").style.width = `${(100 * player.posicao / player.duracao).toFixed(1)}%`;
  $("p-bitrate").textContent = `${kbps.toLocaleString("pt-BR")} kbps`;
  $("p-buffer").textContent = `${player.buffer.toFixed(1)} s`;
  $("p-res").textContent = travou ? "Carregando…" : res;

  enviarTelemetria(travou ? "buffering" : "playing", kbps, travou ? 800 : 0, res);
  if (player.eventos % 5 === 0) salvarProgresso();
  if (player.posicao >= player.duracao) { salvarProgresso(); clearInterval(player.timer); $("p-res").textContent = "Fim"; }
}

// Filme de domínio público: vídeo real e telemetria medida no elemento <video>
async function tocarVideo(t) {
  let posicao = 0;
  try { posicao = (await api3(`playback/${encodeURIComponent(t.slug)}`)).position; } catch (e) { /* começa do zero */ }
  if (posicao >= t.video.duracao_s - 30) posicao = 0;
  const v = document.createElement("video");
  v.controls = true; v.preload = "auto"; v.playsInline = true;
  v.innerHTML = `<source src="${t.video.webm_480p}" type="video/webm">` + (t.video.mp4_360p ? `<source src="${t.video.mp4_360p}" type="video/mp4">` : "");
  player = { slug: t.slug, duracao: t.video.duracao_s, posicao, eventos: 0, buffer: 0, pausado: false, timer: null, video: v, bytes: 0, quadros: 0, inicioTravada: null, rebuffer: 0 };
  $("player").classList.remove("oculto");
  $("player").scrollIntoView({ behavior: "smooth", block: "start" });
  $("p-titulo").textContent = `Assistindo: ${t.titulo} (${t.ano})`;
  $("p-sessao").textContent = auth.session_id;
  $("btn-pausar").classList.add("oculto");
  $("p-fonte").innerHTML = `${esc(t.titulo_original)} · ${esc(t.video.licenca)} · vídeo do <a class="link" href="${t.video.pagina}" target="_blank" rel="noopener">${esc(t.video.fonte)}</a>`;
  const tela = $("tela-video"); tela.innerHTML = ""; tela.classList.add("com-video");
  // o vídeo começa a carregar já (inclusive durante o anúncio)
  let anuncioAtivo = $("plano").value === "basic";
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
  v.addEventListener("playing", () => { if (player?.inicioTravada) { player.rebuffer += Math.round(performance.now() - player.inicioTravada); player.inicioTravada = null; } });
  v.addEventListener("pause", () => { if (player && !v.ended) { salvarProgresso(); enviarTelemetria("paused", 0, 0, v.videoHeight ? v.videoHeight + "p" : "480p"); } });
  v.addEventListener("ended", () => { salvarProgresso(); enviarTelemetria("stopped", 0, 0); });
  player.timer = setInterval(tickVideo, 1000);
}
function tickVideo() {
  const p = player; if (!p || !p.video) return;
  const v = p.video;
  p.posicao = v.currentTime;
  let ahead = 0;
  for (let i = 0; i < v.buffered.length; i++) if (v.buffered.start(i) <= v.currentTime && v.buffered.end(i) >= v.currentTime) ahead = v.buffered.end(i) - v.currentTime;
  p.buffer = ahead;
  const bytes = (v.webkitVideoDecodedByteCount || 0) + (v.webkitAudioDecodedByteCount || 0);
  const kbps = bytes && p.bytes ? Math.max(0, Math.round((bytes - p.bytes) * 8 / 1000)) : (v.paused ? 0 : 1100);
  p.bytes = bytes;
  const q = v.getVideoPlaybackQuality ? v.getVideoPlaybackQuality() : null;
  const perdidos = q ? q.droppedVideoFrames - p.quadros : 0; if (q) p.quadros = q.droppedVideoFrames;
  const travado = !!p.inicioTravada || (v.readyState < 3 && !v.paused);
  const res = v.videoHeight ? `${v.videoHeight}p` : "-";
  $("p-barra").style.width = `${(100 * v.currentTime / (v.duration || p.duracao)).toFixed(1)}%`;
  $("p-bitrate").textContent = v.paused ? "pausado" : `${kbps.toLocaleString("pt-BR")} kbps`;
  $("p-buffer").textContent = `${ahead.toFixed(1)} s`;
  $("p-res").textContent = travado ? "Carregando…" : res;
  if (v.paused || v.ended) return;
  const reb = p.rebuffer; p.rebuffer = 0;
  enviarTelemetria(travado ? "buffering" : "playing", kbps, reb, res, Math.max(0, perdidos));
  if (p.eventos % 5 === 0) salvarProgresso();
}

function enviarTelemetria(estado, kbps, rebufferMs, res, perdidos) {
  if (!player) return;
  player.eventos++;
  const corpo = {
    session_id: String(auth.session_id),
    user_id: `user-${auth.user_id}`,
    media_id: player.slug,
    plan_tier: $("plano").value,
    device: "web",
    network: "wifi",
    cdn_node: "edge-sp",
    bitrate_kbps: kbps,
    buffer_health_s: Number(player.buffer.toFixed(1)),
    rebuffer_ms: rebufferMs,
    dropped_frames: perdidos ?? (rebufferMs ? 3 : 0),
    latency_ms: 20 + Math.round(Math.random() * 15),
    resolution: res || (player.video ? "480p" : PLANOS[$("plano").value].res),
    status: estado,
  };
  api("tema5", "api/v1/telemetry", { method: "POST", body: JSON.stringify(corpo) })
    .then(() => { status("tema5", true); $("p-eventos").textContent = `${player ? player.eventos : ""} eventos enviados ao Tema 5`; })
    .catch(() => { status("tema5", false); $("p-eventos").textContent = "Tema 5 fora do ar: telemetria não enviada"; });
}

function salvarProgresso() {
  if (!player) return;
  api3(`playback/${encodeURIComponent(player.slug)}`, { method: "PUT", body: JSON.stringify({ position: Math.round(player.posicao) }) })
    .catch(() => status("tema3", false));
}

// ---------------------------------------------------------------- início
async function checarSaude() {
  api("tema3", "health").then(() => status("tema3", true)).catch(() => status("tema3", false));
  api("tema4", "saude").then(() => status("tema4", true)).catch(() => status("tema4", false));
  api("tema5", "health").then(() => status("tema5", true)).catch(() => status("tema5", false));
}

function abrirApp() {
  $("tela-login").classList.add("oculto");
  $("tela-app").classList.remove("oculto");
  $("usuario").textContent = auth.email || `Usuário ${auth.user_id}`;
  checarSaude();
  carregarCatalogo();
  carregarPerfis();
  carregarContinuar();
}

(async function iniciar() {
  FILMES = await fetch("filmes.json").then((r) => r.json()).catch(() => []);
  const salvo = ler("auth");
  if (!salvo) return;
  auth = salvo;
  try { await api3("auth/validate"); abrirApp(); }
  catch (e) { auth = null; guardar("auth", null); }
})();
