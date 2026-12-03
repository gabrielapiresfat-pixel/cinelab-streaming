"""Interface mínima do Tema 1 para os outros módulos (identidade e plano da conta).
Config: variável de ambiente PG_DSN (padrão: o container do docker-compose)."""
import os
import psycopg2

DSN = os.getenv("PG_DSN", "postgresql://admin:admin@localhost:5432/lab_dados")


def _query(sql, params=()):
    with psycopg2.connect(DSN) as con, con.cursor() as cur:
        cur.execute(sql, params)
        return cur.fetchall()


def get_conta(conta_id):
    """Dados da conta + limites do plano (telas simultâneas, qualidade)."""
    r = _query("""SELECT c.conta_id, c.nome, c.status, p.nome, p.telas, p.qualidade
                    FROM contas c JOIN planos p USING (plano_id) WHERE c.conta_id = %s""",
               (conta_id,))
    if not r:
        return None
    k = ("conta_id", "nome", "status", "plano", "telas", "qualidade")
    return dict(zip(k, r[0]))


def cobrar(fatura_id, aprovada):
    """Processa a cobrança (fatura + status da conta na mesma transação)."""
    return _query("SELECT processar_cobranca(%s, %s)", (fatura_id, aprovada))[0][0]


if __name__ == "__main__":
    print(get_conta(1))
