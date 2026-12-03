import os

import psycopg
from psycopg.rows import dict_row


def query(sql, params=()):
    # o "with" confirma (commit) e fecha a conexão automaticamente
    with psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row) as conn:
        cursor = conn.execute(sql, params)
        # comandos sem retorno (ex.: UPDATE) devolvem lista vazia
        return cursor.fetchall() if cursor.description else []
