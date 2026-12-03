CREATE TABLE IF NOT EXISTS users (
    id            SERIAL PRIMARY KEY,
    name          VARCHAR(100) NOT NULL,
    email         VARCHAR(150) NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS contents (
    id               VARCHAR(50) PRIMARY KEY,
    title            VARCHAR(150) NOT NULL,
    duration_seconds INTEGER NOT NULL
);

INSERT INTO contents (id, title, duration_seconds) VALUES
    ('1', 'Filme de Ação', 7200),
    ('2', 'Documentário sobre Dados', 3600),
    ('3', 'Série - Episódio 1', 2700)
ON CONFLICT (id) DO NOTHING;
