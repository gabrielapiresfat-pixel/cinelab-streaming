import json
import os
import time

from fastapi import APIRouter, Depends, HTTPException

from database import query
from redis_client import r
from responses import ok
from sessions import current_session

CACHE_TTL = int(os.environ["CACHE_TTL"])

router = APIRouter(prefix="/contents", tags=["Cache"])


def find_in_database(content_id):
    rows = query("SELECT * FROM contents WHERE id = %s", (content_id,))
    return rows[0] if rows else None


def find_with_cache(content_id):
    key = f"cache:content:{content_id}"
    cached = r.get(key)
    if cached:  # cache hit
        return json.loads(cached), "redis"
    content = find_in_database(content_id)  # cache miss
    if content:
        r.set(key, json.dumps(content, ensure_ascii=False), ex=CACHE_TTL)
    return content, "postgres"


@router.get("/{content_id}")
def get_content(content_id: str, use_cache: bool = True, session=Depends(current_session)):
    start = time.perf_counter()
    if use_cache:
        content, source = find_with_cache(content_id)
    else:
        content, source = find_in_database(content_id), "postgres"
    elapsed = (time.perf_counter() - start) * 1000
    if not content:
        raise HTTPException(404, "Conteúdo não encontrado")
    return ok({"content": content, "source": source, "time_ms": round(elapsed, 2)})


@router.delete("/{content_id}/cache")
def clear_cache(content_id: str, session=Depends(current_session)):
    r.delete(f"cache:content:{content_id}")
    return ok({"cleared": content_id})

