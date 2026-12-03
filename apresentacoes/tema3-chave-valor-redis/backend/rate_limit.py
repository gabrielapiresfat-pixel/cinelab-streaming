import os

from fastapi import Depends, HTTPException

from redis_client import r
from sessions import current_session

RATE_LIMIT = int(os.environ["RATE_LIMIT"])
RATE_WINDOW = int(os.environ["RATE_WINDOW"])


def rate_limit(session=Depends(current_session)):
    key = f"rate:{session['user_id']}"
    count = r.incr(key)
    # nx=True: define o prazo só se a chave ainda não tiver um
    r.expire(key, RATE_WINDOW, nx=True)
    if count > RATE_LIMIT:
        wait = r.ttl(key)
        raise HTTPException(
            429,
            f"Limite de requisições atingido. Tente novamente em {wait} segundos",
            headers={"Retry-After": str(wait)},
        )
    return session
