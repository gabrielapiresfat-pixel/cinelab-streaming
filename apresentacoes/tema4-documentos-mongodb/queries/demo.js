// Roteiro de consultas para a apresentação.
// Rodar:  docker exec -i catalogo-mongo mongosh streaming < queries/demo.js
// Ou colar bloco a bloco no mongosh:  docker exec -it catalogo-mongo mongosh streaming

const t = db.titulos;

print("\n=== 1. UM documento traz tudo (substitui ~6 JOINs relacionais) ===");
const serie = t.findOne({ tipo: "serie" });
printjson({
  slug: serie.slug,
  generos: serie.generos,
  idiomas_audio: serie.idiomas_audio,
  legendas: serie.legendas,
  elenco: serie.elenco.length + " atores embutidos",
  temporadas: serie.temporadas.map(s => `T${s.numero}: ${s.episodios.length} episódios`)
});

print("\n=== 2. Atributos variáveis por tipo (ficha_tecnica) ===");
printjson(t.findOne({ tipo: "filme" },        { titulo: 1, ficha_tecnica: 1 }));
printjson(t.findOne({ tipo: "documentario" }, { titulo: 1, ficha_tecnica: 1 }));

print("\n=== 3. Busca textual com relevância (índice txt_catalogo) ===");
printjson(
  t.find(
    { $text: { $search: "detetive investigar caso", $language: "portuguese" } },
    { titulo: 1, tipo: 1, score: { $meta: "textScore" } }
  ).sort({ score: { $meta: "textScore" } }).limit(5).toArray()
);

print("\n=== 4. Filtro em arrays + faixa (índice composto idx_tipo_genero_ano) ===");
const ex = t.find({ tipo: "filme", generos: "Drama", ano: { $gte: 2015 } })
            .sort({ ano: -1 }).limit(20).explain("executionStats");
printjson({
  indice: ex.queryPlanner.winningPlan.inputStage ? ex.queryPlanner.winningPlan : ex.queryPlanner.winningPlan,
  docsExaminados: ex.executionStats.totalDocsExamined,
  retornados: ex.executionStats.nReturned,
  ms: ex.executionStats.executionTimeMillis
});

print("\n=== 5. Mesma consulta SEM índice (COLLSCAN forçado) ===");
const sem = t.find({ tipo: "filme", generos: "Drama", ano: { $gte: 2015 } })
             .sort({ ano: -1 }).limit(20).hint({ $natural: 1 }).explain("executionStats");
printjson({
  docsExaminados: sem.executionStats.totalDocsExamined,
  retornados: sem.executionStats.nReturned,
  ms: sem.executionStats.executionTimeMillis
});

print("\n=== 6. EVOLUÇÃO DE ESQUEMA: novo metadado sem migração ===");
const alvo = t.findOne({ tipo: "filme" }, { slug: 1 });
t.updateOne(
  { slug: alvo.slug },
  { $set: { acessibilidade: { audiodescricao: true, libras: true }, schema_version: 2 } }
);
printjson(t.findOne({ slug: alvo.slug }, { titulo: 1, acessibilidade: 1, schema_version: 1 }));
print("Títulos com audiodescrição (usa índice esparso):",
      t.countDocuments({ "acessibilidade.audiodescricao": true }));
print("Os outros", t.countDocuments({ acessibilidade: { $exists: false } }),
      "documentos continuam válidos, sem ALTER TABLE.");

print("\n=== 7. Validação de esquema REJEITA documento inválido ===");
try {
  t.insertOne({ slug: "invalido", titulo: "Sem campos obrigatórios", tipo: "novela" });
} catch (e) {
  print("Rejeitado:", e.codeName, "(código", e.code + ")");
}

print("\n=== 8. Aggregation: gêneros por quantidade e nota média ===");
printjson(t.aggregate([
  { $unwind: "$generos" },
  { $group: { _id: "$generos", titulos: { $sum: 1 }, nota: { $avg: "$avaliacao.media" } } },
  { $sort: { titulos: -1 } }, { $limit: 5 }
]).toArray());

print("\n=== 9. Índices existentes ===");
t.getIndexes().forEach(i => print(" -", i.name, JSON.stringify(i.key)));
