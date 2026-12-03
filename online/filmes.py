"""Filmes de domínio público (Wikimedia Commons) no formato de documento do catálogo do Tema 4."""
import json, re, unicodedata
import capas

BASE = "https://upload.wikimedia.org/wikipedia/commons"

# (título PT, título original, ano, direção, gêneros, elenco, segundos, arquivo no Commons, pasta hash, sinopse, classificação, mp4 360p disponível)
FILMES = [
    ("Viagem à Lua", "Le Voyage dans la Lune", 1902, "Georges Méliès", ["Ficção Científica", "Fantasia"], ["Georges Méliès", "Bleuette Bernon"], 766, "Le_Voyage_dans_la_Lune_(1902).webm", "6/6d",
     "Um grupo de astrônomos constrói uma cápsula, é disparado por um canhão até a Lua e encontra seus habitantes.", "L", False),
    ("O Grande Roubo do Trem", "The Great Train Robbery", 1903, "Edwin S. Porter", ["Aventura", "Ação"], ["Justus D. Barnes", "G. M. Anderson"], 808, "The_Great_Train_Robbery_(1903).webm", "d/d7",
     "Bandidos assaltam um trem, fogem a cavalo e são perseguidos por moradores da cidade.", "10", False),
    ("O Gabinete do Dr. Caligari", "Das Cabinet des Dr. Caligari", 1920, "Robert Wiene", ["Terror", "Suspense"], ["Werner Krauss", "Conrad Veidt", "Lil Dagover"], 4527, "The_Cabinet_of_Dr._Caligari_(1920).webm", "8/88",
     "Um hipnotizador de feira exibe um sonâmbulo que prevê o futuro, enquanto crimes misteriosos assustam a cidade.", "12", False),
    ("O Garoto", "The Kid", 1921, "Charlie Chaplin", ["Comédia", "Drama"], ["Charlie Chaplin", "Jackie Coogan", "Edna Purviance"], 4196, "The_Kid_(1921).webm", "e/ea",
     "Um vagabundo encontra um bebê abandonado e passa a criá-lo, até que as autoridades tentam separá-los.", "L", False),
    ("Nosferatu", "Nosferatu, eine Symphonie des Grauens", 1922, "F. W. Murnau", ["Terror"], ["Max Schreck", "Gustav von Wangenheim", "Greta Schröder"], 5519, "Nosferatu_(1922).webm", "7/78",
     "Um corretor de imóveis viaja até a Transilvânia para vender uma casa ao misterioso Conde Orlok.", "14", False),
    ("O Homem Mosca", "Safety Last!", 1923, "Fred C. Newmeyer e Sam Taylor", ["Comédia"], ["Harold Lloyd", "Mildred Davis"], 4362, "Safety_Last_(1923).webm", "d/d0",
     "Para impressionar a noiva, um jovem balconista acaba tendo de escalar a fachada de um prédio enorme.", "L", False),
    ("Sherlock Jr.", "Sherlock Jr.", 1924, "Buster Keaton", ["Comédia", "Aventura"], ["Buster Keaton", "Kathryn McGuire"], 2646, "Sherlock_Jr._(1924).webm", "9/95",
     "Um projecionista que sonha ser detetive adormece e entra literalmente no filme que está exibindo.", "L", False),
    ("O Encouraçado Potemkin", "Bronenosets Potyomkin", 1925, "Sergei Eisenstein", ["Drama", "Guerra"], ["Aleksandr Antonov", "Vladimir Barsky"], 4244, "Battleship_Potemkin_(1925).webm", "2/2d",
     "Marinheiros de um navio de guerra se revoltam contra os oficiais, e o motim se espalha pela cidade de Odessa.", "14", False),
    ("O Fantasma da Ópera", "The Phantom of the Opera", 1925, "Rupert Julian", ["Terror", "Romance"], ["Lon Chaney", "Mary Philbin"], 5475, "The_Phantom_of_the_Opera_(1925).webm", "c/c4",
     "Uma figura mascarada que vive sob a Ópera de Paris se obceca por uma jovem cantora.", "12", False),
    ("Em Busca do Ouro", "The Gold Rush", 1925, "Charlie Chaplin", ["Comédia", "Aventura"], ["Charlie Chaplin", "Georgia Hale"], 5708, "The_Gold_Rush_(1925).webm", "2/21",
     "O vagabundo parte para o Alasca atrás de ouro e enfrenta fome, nevascas e um amor não correspondido.", "L", False),
    ("O Mundo Perdido", "The Lost World", 1925, "Harry O. Hoyt", ["Aventura", "Ficção Científica"], ["Wallace Beery", "Bessie Love", "Lewis Stone"], 6150, "The_Lost_World_(1925).webm", "2/2e",
     "Uma expedição chega a um platô isolado na Amazônia onde ainda vivem dinossauros.", "10", False),
    ("A General", "The General", 1926, "Buster Keaton e Clyde Bruckman", ["Comédia", "Ação"], ["Buster Keaton", "Marion Mack"], 4552, "The_General_(1926).webm", "e/ee",
     "Um maquinista persegue sozinho os soldados que roubaram sua locomotiva durante a Guerra Civil americana.", "L", False),
    ("Steamboat Bill Jr.", "Steamboat Bill, Jr.", 1928, "Charles Reisner", ["Comédia"], ["Buster Keaton", "Ernest Torrence"], 4221, "Steamboat_Bill_Jr._(1928).webm", "a/a7",
     "O filho atrapalhado do dono de um barco a vapor tenta provar seu valor, até que um ciclone atinge a cidade.", "L", False),
    ("Jejum de Amor", "His Girl Friday", 1940, "Howard Hawks", ["Comédia", "Romance"], ["Cary Grant", "Rosalind Russell"], 5518, "His_Girl_Friday_(1940).webm", "f/fb",
     "Um editor de jornal tenta impedir que a ex-mulher, sua melhor repórter, largue a profissão para se casar.", "L", True),
    ("Plano 9 do Espaço Sideral", "Plan 9 from Outer Space", 1959, "Ed Wood", ["Ficção Científica", "Terror"], ["Gregory Walcott", "Mona McKinnon", "Bela Lugosi"], 4697, "Plan_9_from_Outer_Space_(1959_film).webm", "e/e8",
     "Alienígenas tentam impedir a humanidade de criar uma arma perigosa ressuscitando os mortos na Terra.", "12", True),
    ("A Pequena Loja dos Horrores", "The Little Shop of Horrors", 1960, "Roger Corman", ["Comédia", "Terror"], ["Jonathan Haze", "Jackie Joseph", "Jack Nicholson"], 4309, "The_Little_Shop_of_Horrors_(1960)_by_Roger_Corman.webm", "2/20",
     "O funcionário de uma floricultura cria uma planta exótica que só se alimenta de sangue humano.", "12", True),
    ("Charada", "Charade", 1963, "Stanley Donen", ["Suspense", "Romance"], ["Cary Grant", "Audrey Hepburn", "Walter Matthau"], 6804, "Charade_(1963).webm", "d/dc",
     "Após a morte do marido, uma mulher é perseguida em Paris por homens atrás de uma fortuna desaparecida.", "12", True),
    ("Demência 13", "Dementia 13", 1963, "Francis Ford Coppola", ["Terror", "Suspense"], ["William Campbell", "Luana Anders"], 4496, "Dementia_13.webm", "1/13",
     "Uma viúva tenta garantir a herança da família do marido num castelo irlandês, onde começam a acontecer assassinatos.", "16", True),
    ("A Noite dos Mortos-Vivos", "Night of the Living Dead", 1968, "George A. Romero", ["Terror"], ["Duane Jones", "Judith O'Dea"], 5753, "Night_of_the_Living_Dead_(1968).webm", "2/24",
     "Um grupo de desconhecidos se refugia numa casa de fazenda cercada por mortos que voltaram à vida.", "16", True),
]


def slugify(t):
    t = unicodedata.normalize("NFKD", t).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", t).strip("-")


def url(arquivo, pasta, sufixo=None):
    nome = arquivo.replace("(", "%28").replace(")", "%29").replace("'", "%27")
    if sufixo is None:  # arquivo original (só usado quando não há versão 480p)
        return f"{BASE}/{pasta}/{nome}"
    return f"{BASE}/transcoded/{pasta}/{nome}/{nome}.{sufixo}"


def documentos():
    docs = []
    for i, (pt, orig, ano, direcao, generos, elenco, seg, arq, pasta, sinopse, classif, tem_mp4) in enumerate(FILMES):
        webm = url(arq, pasta) if arq.startswith("The_Gold_Rush") else url(arq, pasta, "480p.vp9.webm")
        docs.append({
            "slug": "dp-" + slugify(orig) + f"-{ano}",
            "titulo": pt,
            "titulo_original": orig,
            "tipo": "filme",
            "ano": ano,
            "generos": generos,
            "sinopse": sinopse,
            "classificacao_indicativa": classif,
            "schema_version": 1,
            "idiomas_audio": ["sem diálogos (cartelas)"] if ano < 1930 else ["en"],
            "legendas": [],
            "elenco": [{"nome": n} for n in elenco],
            "ficha_tecnica": {"direcao": direcao, "duracao_min": round(seg / 60)},
            "tags": ["dominio-publico", "classico"],
            "capa": capas.capa("dp-" + slugify(orig) + f"-{ano}"),
            "video": {
                "webm_480p": webm,
                "mp4_360p": url(arq, pasta, "360p.mpeg4.mov") if tem_mp4 else None,
                "duracao_s": seg,
                "licenca": "Domínio público",
                "fonte": "Wikimedia Commons",
                "pagina": "https://commons.wikimedia.org/wiki/File:" + arq,
            },
        })
    return docs


if __name__ == "__main__":
    print(json.dumps(documentos()[0], ensure_ascii=False, indent=1))
