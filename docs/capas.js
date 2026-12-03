// Capas dos títulos.
//  - Clássicos em domínio público: cartaz original ou quadro do próprio filme (Wikimedia Commons).
//  - Títulos fictícios do catálogo: ilustração gerada a partir do gênero e do slug (sempre a mesma para o mesmo título).
(function () {
  function semente(texto) { let h = 2166136261; for (const c of String(texto)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
  function aleatorio(seed) { let s = seed || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 10000) / 10000; }; }
  const TINTA = ["#F1E9D8", "#F2B544", "#7FC4C0", "#E98A6F", "#C9B6E4", "#A7C97A"];

  // Cada gênero tem um motivo visual
  const MOTIVOS = {
    "Terror": (r, a) => `<circle cx="${110 + r() * 40}" cy="${70 + r() * 30}" r="${34 + r() * 14}" fill="${a}" opacity=".9"/>
      <path d="M0 230 L18 170 L30 205 L46 150 L60 200 L78 160 L92 210 L110 140 L126 205 L140 165 L156 215 L172 155 L188 205 L200 175 L200 300 L0 300Z" fill="#05080C" opacity=".85"/>`,
    "Ação": (r, a) => Array.from({ length: 7 }, (_, i) => `<rect x="${-60 + i * 42}" y="-40" width="${10 + r() * 14}" height="420" fill="${a}" opacity="${.12 + r() * .35}" transform="rotate(28 100 150)"/>`).join("") +
      `<path d="M30 260 L120 60 L170 260Z" fill="${a}" opacity=".8"/>`,
    "Ficção Científica": (r, a) => Array.from({ length: 34 }, () => `<circle cx="${r() * 200}" cy="${r() * 300}" r="${r() * 1.6 + .3}" fill="#F1E9D8" opacity="${.3 + r() * .7}"/>`).join("") +
      `<circle cx="100" cy="${110 + r() * 30}" r="44" fill="${a}"/><ellipse cx="100" cy="${118 + r() * 20}" rx="78" ry="14" fill="none" stroke="#F1E9D8" stroke-width="3" opacity=".8" transform="rotate(-14 100 125)"/>`,
    "Romance": (r, a, b) => `<circle cx="${80 + r() * 10}" cy="120" r="52" fill="${a}" opacity=".85"/><circle cx="${122 - r() * 10}" cy="138" r="52" fill="${b}" opacity=".7" style="mix-blend-mode:screen"/>`,
    "Comédia": (r) => Array.from({ length: 26 }, () => `<rect x="${r() * 190}" y="${r() * 230}" width="${6 + r() * 10}" height="${6 + r() * 10}" rx="2" fill="${TINTA[Math.floor(r() * TINTA.length)]}" opacity=".85" transform="rotate(${r() * 90} ${r() * 200} ${r() * 300})"/>`).join(""),
    "Drama": (r, a) => `<circle cx="100" cy="190" r="70" fill="${a}" opacity=".9"/>` +
      Array.from({ length: 9 }, (_, i) => `<rect x="0" y="${190 + i * 9}" width="200" height="${3 + i * .6}" fill="#05080C" opacity=".75"/>`).join(""),
    "Suspense": (r, a) => Array.from({ length: 7 }, (_, i) => `<circle cx="100" cy="130" r="${12 + i * 16}" fill="none" stroke="${a}" stroke-width="${5 - i * .5}" opacity="${1 - i * .12}"/>`).join(""),
    "Animação": (r, a, b) => `<path d="M40 120 C 40 60, 120 40, 150 90 S 190 190, 120 200 S 30 190, 40 120Z" fill="${a}" opacity=".9"/>
      <circle cx="${70 + r() * 20}" cy="${210 + r() * 20}" r="22" fill="${b}"/><circle cx="150" cy="70" r="12" fill="#F1E9D8"/>`,
    "Fantasia": (r, a) => Array.from({ length: 20 }, () => `<circle cx="${r() * 200}" cy="${r() * 150}" r="${r() * 1.8 + .4}" fill="#F1E9D8" opacity=".8"/>`).join("") +
      `<path d="M138 60 a34 34 0 1 0 22 60 a28 28 0 1 1 -22 -60Z" fill="${a}"/><path d="M0 240 L40 170 L70 210 L100 140 L130 205 L160 165 L200 230 L200 300 L0 300Z" fill="#05080C" opacity=".7"/>`,
    "Crime": (r, a) => Array.from({ length: 12 }, (_, i) => `<rect x="0" y="${30 + i * 18}" width="200" height="9" fill="${a}" opacity=".22"/>`).join("") +
      `<path d="M100 0 L40 300 L160 300Z" fill="#F1E9D8" opacity=".12"/><circle cx="100" cy="150" r="10" fill="${a}"/>`,
    "Aventura": (r, a) => `<circle cx="${130 + r() * 30}" cy="80" r="26" fill="${a}"/>
      <path d="M0 250 L60 130 L95 190 L130 110 L200 250 L200 300 L0 300Z" fill="#05080C" opacity=".8"/><path d="M130 110 L145 140 L118 140Z" fill="#F1E9D8" opacity=".8"/>`,
    "Musical": (r, a) => Array.from({ length: 16 }, (_, i) => { const h = 20 + r() * 120; return `<rect x="${10 + i * 11.5}" y="${200 - h}" width="7" height="${h}" rx="3" fill="${a}" opacity="${.5 + r() * .5}"/>`; }).join(""),
    "Guerra": (r, a) => Array.from({ length: 6 }, () => `<circle cx="${r() * 200}" cy="${120 + r() * 70}" r="${20 + r() * 34}" fill="#F1E9D8" opacity=".08"/>`).join("") +
      `<rect x="0" y="200" width="200" height="100" fill="#05080C" opacity=".8"/><circle cx="60" cy="90" r="18" fill="${a}" opacity=".9"/>`,
    "Documentário": (r, a) => Array.from({ length: 6 }, (_, i) => `<line x1="${i * 40}" y1="0" x2="${i * 40}" y2="300" stroke="#F1E9D8" opacity=".08"/>`).join("") +
      `<circle cx="100" cy="130" r="50" fill="none" stroke="${a}" stroke-width="6"/><circle cx="100" cy="130" r="18" fill="${a}"/>`,
  };

  function ilustracao(t, c1, c2) {
    const r = aleatorio(semente(t.slug || t.titulo));
    const genero = (t.generos || []).find((g) => MOTIVOS[g]) || (t.tipo === "documentario" ? "Documentário" : null);
    const a = TINTA[Math.floor(r() * TINTA.length)], b = TINTA[Math.floor(r() * TINTA.length)];
    const desenho = (MOTIVOS[genero] || MOTIVOS["Suspense"])(r, a, b);
    return `<svg class="poster-arte" viewBox="0 0 200 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs><linearGradient id="g${semente(t.slug)}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs>
      <rect width="200" height="300" fill="url(#g${semente(t.slug)})"/>${desenho}</svg>`;
  }

  window.CAPAS = { ilustracao };
})();
