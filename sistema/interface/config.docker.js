// Configuração da versão Docker: as chamadas da interface vão para o gateway (/api/gateway),
// que responde com os bancos de verdade (PostgreSQL, Neo4j, Redis, MongoDB e InfluxDB).
window.CINELAB_CONFIG = {
  modo: "docker",
  supabaseUrl: "/api/gateway",
  supabaseKey: "docker",
};
