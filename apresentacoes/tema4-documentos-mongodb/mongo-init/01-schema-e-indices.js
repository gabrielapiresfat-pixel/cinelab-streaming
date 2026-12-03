// Executado automaticamente pelo container do MongoDB na primeira inicialização.
// Cria a coleção "titulos" com validação de esquema FLEXÍVEL e todos os índices.

const dbStreaming = db.getSiblingDB("streaming");

dbStreaming.createCollection("titulos", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      // Somente o NÚCLEO é obrigatório. O restante (ficha técnica, extras) é livre.
      required: ["slug", "titulo", "tipo", "ano", "generos", "sinopse"],
      properties: {
        slug:   { bsonType: "string", pattern: "^[a-z0-9-]+$" },
        titulo: { bsonType: "string", minLength: 1 },
        tipo:   { enum: ["filme", "serie", "documentario"] },
        ano:    { bsonType: "int", minimum: 1900, maximum: 2100 },
        generos: {
          bsonType: "array", minItems: 1, uniqueItems: true,
          items: { bsonType: "string" }
        },
        sinopse: { bsonType: "string", minLength: 10 },
        classificacao_indicativa: { enum: ["L", "10", "12", "14", "16", "18"] },
        schema_version: { bsonType: "int", minimum: 1 },
        idiomas_audio: { bsonType: "array", items: { bsonType: "string" } },
        legendas:      { bsonType: "array", items: { bsonType: "string" } },
        // ficha_tecnica: objeto com atributos VARIÁVEIS por título (sem additionalProperties:false)
        ficha_tecnica: { bsonType: "object" },
        elenco: {
          bsonType: "array",
          items: {
            bsonType: "object",
            required: ["nome"],
            properties: {
              nome: { bsonType: "string" },
              personagem: { bsonType: "string" }
            }
          }
        }
      }
    }
  },
  // "moderate": valida inserts e updates de docs válidos; não quebra docs antigos
  validationLevel: "moderate",
  validationAction: "error"
});

const titulos = dbStreaming.titulos;

// 1) Chave natural única (URL amigável)
titulos.createIndex({ slug: 1 }, { unique: true, name: "uq_slug" });

// 2) Busca textual com pesos, em português (stemming + stopwords)
titulos.createIndex(
  { titulo: "text", sinopse: "text", "elenco.nome": "text", "ficha_tecnica.direcao": "text" },
  {
    name: "txt_catalogo",
    weights: { titulo: 10, "elenco.nome": 5, "ficha_tecnica.direcao": 5, sinopse: 1 },
    default_language: "portuguese"
  }
);

// 3) Índices multikey (campos array) para filtros
titulos.createIndex({ generos: 1 }, { name: "idx_generos" });
titulos.createIndex({ idiomas_audio: 1 }, { name: "idx_idiomas_audio" });
titulos.createIndex({ legendas: 1 }, { name: "idx_legendas" });

// 4) Compostos para as telas mais comuns (ESR: Equality, Sort, Range)
titulos.createIndex({ tipo: 1, generos: 1, ano: -1 }, { name: "idx_tipo_genero_ano" });
titulos.createIndex({ tipo: 1, "avaliacao.media": -1 }, { name: "idx_tipo_nota" });

// 5) Índice parcial: só títulos em destaque (índice pequeno, consulta rápida)
titulos.createIndex(
  { destaque_ate: 1 },
  { name: "idx_destaque_parcial", partialFilterExpression: { destaque: true } }
);

// 6) Índice esparso em campo adicionado DEPOIS (evolução de esquema)
titulos.createIndex(
  { "acessibilidade.audiodescricao": 1 },
  { name: "idx_audiodescricao", sparse: true }
);

// 7) Índice por ano (filtros só por ano e faixas)
titulos.createIndex(
  { ano: -1 },
  { name: "idx_ano" }
);

print("Coleção 'titulos' criada com validação e índices.");
