import os

from fastapi import Depends, FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from starlette.exceptions import HTTPException

import auth
import cache
import playback
import sessions
import tokens
from database import query
from rate_limit import rate_limit
from redis_client import r
from responses import error, ok

app = FastAPI(title="Streaming - Tema 3: Sessões, Tokens e Cache")

# CORS: define quais frontends podem chamar a API pelo navegador
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.environ["CORS_ORIGINS"].split(","),
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(tokens.router)

# rotas com limite de requisições por usuário
limited = [Depends(rate_limit)]
app.include_router(sessions.router, dependencies=limited)
app.include_router(playback.router, dependencies=limited)
app.include_router(cache.router, dependencies=limited)


@app.exception_handler(HTTPException)
def http_error(request, exc):
    return error(exc.status_code, exc.detail, exc.headers)


@app.exception_handler(RequestValidationError)
def validation_error(request, exc):
    return error(422, "Dados inválidos")


@app.get("/health")
def health():
    query("SELECT 1")
    r.ping()
    return ok({"postgres": "ok", "redis": "ok"})
