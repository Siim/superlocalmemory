export { MemoryStore, createMemoryStore } from "./memory-store.js";
export { createLocalEmbeddings, createNoOpEmbeddings, DEFAULT_MODEL, DIMENSIONS } from "./embeddings.js";
export { saveData, loadData, dataExists, ensureDataDir, DEFAULT_DATA_DIR } from "./persistence.js";
export type {
  Memory,
  MemoryMetadata,
  MemoryType,
  MemoryScope,
  SearchOptions,
  SearchResult,
  AddMemoryResult,
  MemoryStoreConfig,
  EmbeddingProvider,
  Profile,
} from "./types.js";
