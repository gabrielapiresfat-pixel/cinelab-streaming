-- Tema 1: Assinaturas, Faturamento e Contas (modelo relacional)
CREATE TABLE planos (
    plano_id  SMALLINT PRIMARY KEY,
    nome      VARCHAR(50) NOT NULL UNIQUE,
    telas     SMALLINT NOT NULL CHECK (telas > 0),
    qualidade VARCHAR(20) NOT NULL,
    anuncios  BOOLEAN NOT NULL
);

CREATE TABLE historico_precos (
    plano_id        SMALLINT NOT NULL REFERENCES planos(plano_id),
    vigencia_inicio DATE NOT NULL,
    vigencia_fim    DATE,
    preco           NUMERIC(10,2) NOT NULL CHECK (preco > 0),
    PRIMARY KEY (plano_id, vigencia_inicio)
);

CREATE TABLE contas (
    conta_id          INT PRIMARY KEY,
    nome              VARCHAR(100) NOT NULL,
    email             VARCHAR(150) NOT NULL UNIQUE,
    uf                CHAR(2) NOT NULL,
    plano_id          SMALLINT NOT NULL REFERENCES planos(plano_id),
    data_cadastro     DATE NOT NULL,
    data_cancelamento DATE,
    status            VARCHAR(10) NOT NULL DEFAULT 'ativa'                  -- NOVO
                      CHECK (status IN ('ativa','suspensa','cancelada')),
    CHECK (data_cancelamento IS NULL OR data_cancelamento >= data_cadastro)
);

CREATE TABLE faturas (
    fatura_id       SERIAL PRIMARY KEY,
    conta_id        INT NOT NULL REFERENCES contas(conta_id),
    plano_id        SMALLINT NOT NULL REFERENCES planos(plano_id),
    competencia     DATE NOT NULL,
    data_vencimento DATE NOT NULL,
    valor           NUMERIC(10,2) NOT NULL CHECK (valor >= 0),
    forma_pagamento VARCHAR(20) NOT NULL
        CHECK (forma_pagamento IN ('cartao_credito','pix','boleto','cartao_debito')),
    status          VARCHAR(10) NOT NULL CHECK (status IN ('paga','pendente','falhou')),
    data_pagamento  DATE,
    UNIQUE (conta_id, competencia),                                          -- uma fatura por conta por mês
    CONSTRAINT chk_paga_tem_data                                             -- NOVO
        CHECK ((status = 'paga') = (data_pagamento IS NOT NULL))
);

CREATE INDEX idx_faturas_competencia ON faturas (competencia);
CREATE INDEX idx_faturas_status            ON faturas (status);
