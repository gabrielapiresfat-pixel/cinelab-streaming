# Versão online (GitHub Pages + Supabase)

**Link:** https://gabrielapiresfat-pixel.github.io/cinelab-streaming/

A versão completa do sistema (pasta [`../sistema/`](../sistema/)) usa cinco bancos diferentes rodando em Docker e só funciona localmente. Para o projeto poder ser aberto por qualquer pessoa no navegador, existe esta versão online, com as mesmas telas e o mesmo fluxo:

| Tema | Na versão completa | Na versão online |
| :---: | :--- | :--- |
| 1 | PostgreSQL local | **PostgreSQL no Supabase**: mesmas tabelas (`planos`, `historico_precos`, `contas`, `faturas`), amostra de 1 a cada 15 contas do dataset do grupo, e as consultas Q1 a Q4 do relatório rodando ao vivo |
| 2 | Neo4j + consulta Cypher | Grafo gerado pelo `seed.py` do grupo (mesma semente) e a mesma recomendação "quem assistiu também assistiu" calculada no navegador |
| 3 | Redis (sessões, tokens, progresso) | **Supabase**: as chaves do Redis viraram tabelas com expiração (`t3_sessoes`, `t3_tokens`, `t3_progresso`) e as rotas viraram funções |
| 4 | MongoDB + API | Catálogo gerado pelo `seed.py` do grupo (mesma semente), com busca, filtros e detalhes feitos no navegador, mais 19 filmes de domínio público que tocam de verdade |
| 5 | InfluxDB + Grafana | **Supabase**: tabela de série temporal com retenção de 7 dias e um painel de telemetria na própria interface |

## Como foi montado

```
online/
├── README.md
└── supabase/
    ├── 01_schema.sql            tabelas + funções (RPC) que a interface chama
    ├── 02_dados_tema1.sql       planos, preços e amostra das contas/faturas do Tema 1
    ├── 03_contas_teste.sql      login com a senha de teste para todas as contas da amostra
    └── gerar_amostra_tema1.py   gera o 02 a partir dos CSVs do gerar_dados.py do Tema 1
docs/                            site publicado no GitHub Pages
├── index.html, style.css, app.js
├── apresentacoes.js             conteúdo de "Como cada tema funciona"
├── config.js                    URL e chave pública do Supabase
└── dados/
    ├── catalogo.json            1.500 documentos do Tema 4 + 80 títulos do grafo + 19 filmes de domínio público
    └── grafo.json               usuários, títulos e arestas ASSISTIU do Tema 2
```

## Filmes de domínio público

O catálogo tem 19 filmes completos em domínio público (Viagem à Lua, Nosferatu, O Garoto, O Gabinete do Dr. Caligari, O Encouraçado Potemkin, O Fantasma da Ópera, Charada, A Noite dos Mortos-Vivos e outros). O vídeo vem direto do [Wikimedia Commons](https://commons.wikimedia.org/wiki/Category:Films_in_the_public_domain), na versão de 480p, e cada filme mostra o link da sua página de origem. No player, a telemetria (Tema 5) é medida no próprio vídeo: buffer à frente, resolução, bitrate decodificado, quadros perdidos e travamentos. No plano com anúncios, aparece um anúncio de 5 segundos antes do filme.

## Painéis

A aba **Painéis** começa com "Como cada tema funciona": para cada tema, o que o grupo fez, o caminho dos dados por trás, o modelo, o código principal e como ficou na versão online, com números ao vivo.

## Acesso de teste

Todas as contas da amostra do Tema 1 (quase 3 mil assinantes) e a conta de demonstração entram com a **mesma senha de teste: `teste123`**. Exemplos, que também aparecem na tela de login:

| E-mail | Plano | Histórico |
| :--- | :--- | :--- |
| `demo@cinelab.com` | Premium | conta nova |
| `sofia.15225@email.com` | Padrão com anúncios | 36 faturas (2023 a 2025) |
| `juliana.14160@email.com` | Padrão | 36 faturas |
| `gabriela.33360@email.com` | Premium | 36 faturas |

Também é possível criar uma conta nova pela própria tela, escolhendo o plano.

## Segurança

O navegador só usa a chave pública (`anon`) do Supabase. Todas as tabelas têm RLS ligado e nenhuma política de acesso, então a chave pública **não lê nenhuma tabela**: ela só pode chamar as funções liberadas no fim do `01_schema.sql` (cadastro, login, progresso, conta, painéis e telemetria). Senhas são guardadas com bcrypt (`pgcrypto`).

## Como recriar em outro projeto Supabase

1. Crie um projeto no Supabase.
2. No SQL Editor, rode `supabase/01_schema.sql`, depois `supabase/02_dados_tema1.sql` e por fim `supabase/03_contas_teste.sql`.
3. Em **Project Settings → API Keys**, copie a URL do projeto e a chave publicável para `docs/config.js`.
4. No GitHub, em **Settings → Pages**, publique a pasta `/docs` da branch `main`.
