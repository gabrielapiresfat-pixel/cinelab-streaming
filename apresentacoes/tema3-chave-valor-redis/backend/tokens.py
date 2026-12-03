import os
import secrets

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from redis_client import r
from responses import ok

ACCESS_TTL = int(os.environ["ACCESS_TTL"])
REFRESH_TTL = int(os.environ["REFRESH_TTL"])

router = APIRouter(prefix="/tokens", tags=["Tokens"])


class RefreshBody(BaseModel):
    refresh_token: str


class RevokeBody(BaseModel):
    token: str


def create_token(kind, session_id, ttl):
    token = secrets.token_urlsafe(32)
    key = f"{kind}:{token}"
    r.set(key, session_id, ex=ttl)
    # guarda os tokens da sessão para revogar todos no logout
    r.sadd(f"session_tokens:{session_id}", key)
    r.expire(f"session_tokens:{session_id}", REFRESH_TTL)
    return token


def create_tokens(session_id):
    return {
        "access_token": create_token("access", session_id, ACCESS_TTL),
        "refresh_token": create_token("refresh", session_id, REFRESH_TTL),
        "token_type": "bearer",
        "expires_in": ACCESS_TTL,
    }


def revoke_session_tokens(session_id):
    set_key = f"session_tokens:{session_id}"
    r.delete(set_key, *r.smembers(set_key))


@router.post("/refresh")
def refresh(body: RefreshBody):
    session_id = r.get(f"refresh:{body.refresh_token}")
    if not session_id or not r.exists(f"session:{session_id}"):
        raise HTTPException(401, "Refresh token inválido ou expirado")
    return ok({
        "access_token": create_token("access", session_id, ACCESS_TTL),
        "token_type": "bearer",
        "expires_in": ACCESS_TTL,
    })


@router.post("/revoke")
def revoke(body: RevokeBody):
    if not r.delete(f"access:{body.token}", f"refresh:{body.token}"):
        raise HTTPException(404, "Token não encontrado")
    return ok({"revoked": True})
