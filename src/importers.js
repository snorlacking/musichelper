const photoModules = import.meta.glob([
  "./import/photo.js",
  "./import/photo.ts",
  "./import/photo/index.js",
  "./import/photo/index.ts",
]);

const searchModules = import.meta.glob([
  "./import/search.js",
  "./import/search.ts",
  "./import/search/index.js",
  "./import/search/index.ts",
]);

async function loadFirst(modules) {
  const loader = Object.values(modules)[0];
  if (!loader) return null;
  return loader();
}

export async function getPhotoImporter() {
  const mod = await loadFirst(photoModules);
  if (!mod || typeof mod.importFromPhoto !== "function") return null;
  return mod;
}

export async function getSearchImporter() {
  const mod = await loadFirst(searchModules);
  if (!mod || typeof mod.searchPieces !== "function" || typeof mod.importSearchResult !== "function") {
    return null;
  }
  return mod;
}
