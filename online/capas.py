"""Capas dos filmes de domínio público: cartazes (domínio público) ou um quadro do próprio filme, do Wikimedia Commons."""
import hashlib, urllib.parse

BASE = "https://upload.wikimedia.org/wikipedia/commons/thumb"
CARTAZES = {
    "dp-das-cabinet-des-dr-caligari-1920": "Das Kabinett des Doktor Caligari 1920 Poster.jpg",
    "dp-charade-1963": "Charade (1963 poster).jpg",
    "dp-the-general-1926": "The General (1926) - Movie Poster 2.png",
    "dp-his-girl-friday-1940": "His Girl Friday (1940 poster) crop.jpg",
    "dp-the-gold-rush-1925": "Gold rush poster.jpg",
    "dp-the-great-train-robbery-1903": "Great Train Robbery Poster.jpeg",
    "dp-the-kid-1921": "The Kid (1921) poster.jpg",
    "dp-the-little-shop-of-horrors-1960": "The Little Shop of Horrors (1960) - Half-Sheet poster.webp",
    "dp-the-lost-world-1925": "The Lost World (1925) - film poster (cropped).jpg",
    "dp-night-of-the-living-dead-1968": "Night Of The Living Dead (1968) - Poster.jpg",
    "dp-the-phantom-of-the-opera-1925": "Phantom of the opera 1925 poster.jpg",
    "dp-plan-9-from-outer-space-1959": "Plan nine from outer space.jpg",
    "dp-bronenosets-potyomkin-1925": "Vintage Potemkin.jpg",
    "dp-safety-last-1923": "Safety last poster.jpg",
    "dp-sherlock-jr-1924": "Sherlock jr poster.jpg",
    "dp-steamboat-bill-jr-1928": "Steamboat bill poster.jpg",
}
QUADROS = {  # quadro do próprio filme (segundo do vídeo)
    "dp-le-voyage-dans-la-lune-1902": ("Le Voyage dans la Lune (1902).webm", 330),
    "dp-nosferatu-eine-symphonie-des-grauens-1922": ("Nosferatu (1922).webm", 1500),
    "dp-dementia-13-1963": ("Dementia 13.webm", 600),
}


def _partes(nome):
    n = nome.replace(" ", "_")
    h = hashlib.md5(n.encode("utf-8")).hexdigest()
    return n, f"{h[0]}/{h[:2]}"


def url_cartaz(nome, largura=500):
    n, pasta = _partes(nome)
    q = urllib.parse.quote(n)
    ext = n.rsplit(".", 1)[1].lower()
    sufixo = ".png" if ext == "webp" else ""  # o Commons gera miniaturas de webp em png
    return f"{BASE}/{pasta}/{q}/{largura}px-{q}{sufixo}"


def url_quadro(nome, seg, largura=500):
    n, pasta = _partes(nome)
    q = urllib.parse.quote(n)
    return f"{BASE}/{pasta}/{q}/{largura}px-seek%3D{seg}-{q}.jpg"


def capa(slug):
    if slug in CARTAZES:
        nome = CARTAZES[slug]
        return {"url": url_cartaz(nome), "tipo": "cartaz", "pagina": "https://commons.wikimedia.org/wiki/File:" + urllib.parse.quote(nome.replace(" ", "_")), "licenca": "Domínio público"}
    if slug in QUADROS:
        nome, seg = QUADROS[slug]
        return {"url": url_quadro(nome, seg), "tipo": "quadro do filme", "pagina": "https://commons.wikimedia.org/wiki/File:" + urllib.parse.quote(nome.replace(" ", "_")), "licenca": "Domínio público"}
    return None


if __name__ == "__main__":
    import json
    print(json.dumps({s: capa(s)["url"] for s in list(CARTAZES) + list(QUADROS)}, indent=0)[:600])
