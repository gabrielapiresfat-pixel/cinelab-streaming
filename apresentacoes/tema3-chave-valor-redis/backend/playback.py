import time
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from redis_client import r
from responses import ok
from sessions import current_session

router = APIRouter(prefix="/playback", tags=["Reprodução"])


class ProgressBody(BaseModel):
    position: int = Field(ge=0)  # posição em segundos


def read_progress(user_id, content_id):
    data = r.hgetall(f"progress:{user_id}:{content_id}")
    if not data:
        return None
    return {
        "content_id": content_id,
        "position": int(data["position"]),
        "last_access": data["last_access"],
    }


@router.get("/continue")
def continue_watching(session=Depends(current_session)):
    user_id = session["user_id"]
    # 10 conteúdos, do acesso mais recente para o mais antigo
    ids = r.zrevrange(f"continue:{user_id}", 0, 9)
    return ok([read_progress(user_id, content_id) for content_id in ids])


@router.put("/{content_id}")
def save_progress(content_id: str, body: ProgressBody, session=Depends(current_session)):
    user_id = session["user_id"]
    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    r.hset(f"progress:{user_id}:{content_id}", mapping={"position": body.position, "last_access": now})
    # a pontuação é o horário do acesso, usada para ordenar
    r.zadd(f"continue:{user_id}", {content_id: time.time()})
    return ok(read_progress(user_id, content_id))


@router.get("/{content_id}")
def get_progress(content_id: str, session=Depends(current_session)):
    progress = read_progress(session["user_id"], content_id)
    if not progress:
        raise HTTPException(404, "Progresso não encontrado")
    return ok(progress)
