import os

import redis

# decode_responses=True faz o Redis devolver texto em vez de bytes
r = redis.Redis.from_url(os.environ["REDIS_URL"], decode_responses=True)
