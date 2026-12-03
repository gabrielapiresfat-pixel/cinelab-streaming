import os
import uuid

from fastapi import APIRouter, Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from redis_client import r
from responses import ok
from tokens import revoke_session_tokens

SESSION_TTL = int(os.environ["SESSION_TTL"])

router = APIRouter(prefix="/sessions", tags=["Sessões"])
bearer = HTTPBearer(auto_error=False)


def create_session(user_id):
    session_id = uuid.uuid4().hex
    r.set(f"session:{session_id}", user_id, ex=SESSION_TTL)
    r.sadd(f"user_sessions:{user_id}", session_id)
    r.expire(f"user_sessions:{user_id}", SESSION_TTL)
    return session_id


def delete_session(session_id, user_id):
    r.delete(f"session:{session_id}")
    r.srem(f"user_sessions:{user_id}", session_id)
    revoke_session_tokens(session_id)


def current_session(credentials: HTTPAuthorizationCredentials = Depends(bearer)):
    # access token -> sessão -> usuário
    if credentials:
        session_id = r.get(f"access:{credentials.credentials}")
        if session_id:
            user_id = r.get(f"session:{session_id}")
            if user_id:
                return {"session_id": session_id, "user_id": int(user_id)}
    raise HTTPException(401, "Sessão expirada ou token inválido")


@router.get("")
def list_sessions(session=Depends(current_session)):
    active = []
    for session_id in r.smembers(f"user_sessions:{session['user_id']}"):
        ttl = r.ttl(f"session:{session_id}")
        if ttl < 0:  # já expirou: remove da lista
            r.srem(f"user_sessions:{session['user_id']}", session_id)
        else:
            active.append({"session_id": session_id, "expires_in": ttl})
    return ok(active)


@router.delete("/{session_id}")
def end_session(session_id: str, session=Depends(current_session)):
    if not r.sismember(f"user_sessions:{session['user_id']}", session_id):
        raise HTTPException(404, "Sessão não encontrada")
    delete_session(session_id, session["user_id"])
    return ok({"ended": session_id})
