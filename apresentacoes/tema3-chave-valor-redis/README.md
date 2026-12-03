# Streaming - Tema 3: Sessões, Tokens e Cache

Backend com Python, FastAPI, Redis, PostgreSQL e Docker Compose.

## Como executar

```bash
cp .env.example .env      # somente na primeira vez
sudo docker compose up --build
```

- API: http://localhost:8000
- Swagger: http://localhost:8000/docs

## Uso do Redis

| Chave | Tipo | Função |
|---|---|---|
| session:{id} | String com TTL | Sessão ativa |
| user_sessions:{user} | Set | Sessões do usuário |
| access:{token} | String com TTL | Access token (15 min) |
| refresh:{token} | String com TTL | Refresh token (7 dias) |
| session_tokens:{id} | Set | Tokens da sessão |
| progress:{user}:{content} | Hash | Posição e último acesso |
| continue:{user} | Sorted Set | Continuar assistindo |
| cache:content:{id} | String com TTL | Cache-Aside (60 s) |
| rate:{user} | Contador (INCR) | 20 requisições por 60 s |

O PostgreSQL guarda os dados permanentes: users e contents.

## Integração com o Frontend

Endereço da API: `http://localhost:8000`

### Autenticação

1. Faça login em `POST /auth/login`.
2. Envie o cabeçalho `Authorization: Bearer <access_token>` nas rotas protegidas.
3. Quando o access token expirar (401), use `POST /tokens/refresh`.
4. Se a renovação também retornar 401, faça login novamente.

### Endpoints

| Método | Rota | Token | Limite | Parâmetros |
|---|---|---|---|---|
| GET | /health | Não | Não | - |
| POST | /auth/register | Não | Não | name, email, password (mín. 6) |
| POST | /auth/login | Não | Não | email, password |
| POST | /auth/logout | Sim | Não | - |
| GET | /auth/validate | Sim | Não | - |
| POST | /tokens/refresh | Não | Não | refresh_token |
| POST | /tokens/revoke | Não | Não | token |
| GET | /sessions | Sim | Sim | - |
| DELETE | /sessions/{session_id} | Sim | Sim | session_id na URL |
| PUT | /playback/{content_id} | Sim | Sim | position (segundos) |
| GET | /playback/continue | Sim | Sim | - |
| GET | /playback/{content_id} | Sim | Sim | content_id na URL |
| GET | /contents/{content_id} | Sim | Sim | use_cache (opcional, padrão true) |
| DELETE | /contents/{content_id}/cache | Sim | Sim | content_id na URL |

### Formato das respostas

```json
{"success": true, "data": {}, "error": null}
```

```json
{"success": false, "data": null, "error": "mensagem"}
```

### Exemplos

**Cadastro** - `POST /auth/register` (status 201)

```json
{"name": "Ana", "email": "ana@teste.com", "password": "123456"}
```

```json
{"success": true, "data": {"id": 1, "name": "Ana", "email": "ana@teste.com"}, "error": null}
```

**Login** - `POST /auth/login`

```json
{"email": "ana@teste.com", "password": "123456"}
```

```json
{"success": true, "data": {"user_id": 1, "session_id": "abc", "access_token": "xxx", "refresh_token": "yyy", "token_type": "bearer", "expires_in": 900}, "error": null}
```

**Validar** - `GET /auth/validate`

```json
{"success": true, "data": {"session_id": "abc", "user_id": 1}, "error": null}
```

**Renovar** - `POST /tokens/refresh`

```json
{"refresh_token": "yyy"}
```

```json
{"success": true, "data": {"access_token": "zzz", "token_type": "bearer", "expires_in": 900}, "error": null}
```

**Revogar** - `POST /tokens/revoke` (revoga somente o token enviado)

```json
{"token": "yyy"}
```

```json
{"success": true, "data": {"revoked": true}, "error": null}
```

**Logout** - `POST /auth/logout` (encerra a sessão e seus tokens)

```json
{"success": true, "data": {"logged_out": true}, "error": null}
```

**Sessões** - `GET /sessions`

```json
{"success": true, "data": [{"session_id": "abc", "expires_in": 604791}], "error": null}
```

**Encerrar sessão** - `DELETE /sessions/abc`

```json
{"success": true, "data": {"ended": "abc"}, "error": null}
```

**Salvar progresso** - `PUT /playback/1`

```json
{"position": 120}
```

```json
{"success": true, "data": {"content_id": "1", "position": 120, "last_access": "2026-12-02T23:29:03+00:00"}, "error": null}
```

`GET /playback/1` retorna o mesmo formato. `GET /playback/continue` retorna uma lista com até 10 itens, do mais recente ao mais antigo.

**Conteúdo** - `GET /contents/1`

```json
{"success": true, "data": {"content": {"id": "1", "title": "Filme de Ação", "duration_seconds": 7200}, "source": "redis", "time_ms": 0.18}, "error": null}
```

**Limpar cache** - `DELETE /contents/1/cache`

```json
{"success": true, "data": {"cleared": "1"}, "error": null}
```

### Erros HTTP

| Código | Significado | O que fazer |
|---|---|---|
| 401 | Login incorreto, token ou sessão inválidos | Renovar o token ou fazer login |
| 404 | Recurso não encontrado | Conferir o ID |
| 409 | E-mail já cadastrado | Usar outro e-mail |
| 422 | Dados inválidos | Conferir os campos |
| 429 | Limite de requisições | Aguardar o tempo informado |
| 500 | Erro interno (fora do formato padrão) | Ver os logs da

### Consumo por outros grupos

- Para saber quem é o usuário, repasse o token recebido para `GET /auth/validate`.
- Para um frontend em outro endereço, ajuste `CORS_ORIGINS` no `.env` e rode `sudo docker compose up -d api`.
- De outro computador, use o IP da máquina no lugar de `localhost` (a rede precisa permitir o acesso).

### Pontos a confirmar com os outros grupos

- ID de usuário: proposto como número inteiro.
- ID de conteúdo: proposto como texto.
- As tabelas users e contents são mínimas, para este módulo funcionar.

## Desempenho do cache

Média de 100 consultas ao mesmo conteúdo, medida no nosso computador:

| Consulta | Tempo médio |
|---|---|
| Sem cache (PostgreSQL, inclui abrir a conexão) | 9,13 ms |
| Com cache (Redis) | 0,16 ms |

Para reproduzir:

```bash
sudo docker compose exec -T api python <<'EOF'
from cache import get_content
s = {"user_id": 999}
for usar in (False, True):
    t = [get_content("1", usar, s)["data"]["time_ms"] for _ in range(100)]
    print("com cache" if usar else "sem cache", round(sum(t) / len(t), 2), "ms")
EOF
```

## Comandos úteis

```bash
sudo docker compose logs -f api
sudo docker compose exec redis redis-cli --raw
sudo docker compose exec postgres psql -U streaming -d streaming
sudo docker compose down
```
