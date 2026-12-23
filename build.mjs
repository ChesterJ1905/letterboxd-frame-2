if (process.env.TMDB_API_KEY) {
  await import("./enrich-posters.mjs");
} else {
  console.warn("TMDB_API_KEY unavailable. Using saved posters only.");
}
