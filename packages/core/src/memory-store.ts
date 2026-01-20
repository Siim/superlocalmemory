import { create, insert, search, remove } from "@orama/orama";
import type { Orama, Results, AnyOrama } from "@orama/orama";
import { createLocalEmbeddings, createNoOpEmbeddings, DIMENSIONS } from "./embeddings.js";
import { saveData, loadData, createEmptyData, type PersistenceConfig } from "./persistence.js";
import type {
  Memory,
  MemoryMetadata,
  SearchOptions,
  SearchResult,
  AddMemoryResult,
  MemoryStoreConfig,
  EmbeddingProvider,
  Profile,
} from "./types.js";

const SCHEMA_WITH_VECTORS = {
  id: "string",
  content: "string",
  summary: "string",
  containerTag: "string",
  metadataJson: "string",
  embedding: `vector[${DIMENSIONS}]`,
  createdAt: "number",
  updatedAt: "number",
} as const;

const SCHEMA_TEXT_ONLY = {
  id: "string",
  content: "string",
  summary: "string",
  containerTag: "string",
  metadataJson: "string",
  createdAt: "number",
  updatedAt: "number",
} as const;

type OramaDoc = {
  id: string;
  content: string;
  summary: string;
  containerTag: string;
  metadataJson: string;
  embedding?: number[];
  createdAt: number;
  updatedAt: number;
};

export class MemoryStore {
  private db: AnyOrama | null = null;
  private embeddings: EmbeddingProvider;
  private config: MemoryStoreConfig;
  private persistenceConfig: PersistenceConfig;
  private memories: Map<string, Memory> = new Map();
  private saveDebounceTimer: NodeJS.Timeout | null = null;
  private useVectors: boolean;

  constructor(config: MemoryStoreConfig = {}) {
    this.config = config;
    this.persistenceConfig = { dataPath: config.dataPath };
    this.useVectors = config.embeddingModel !== "none";
    this.embeddings = this.useVectors
      ? createLocalEmbeddings(config.embeddingModel)
      : createNoOpEmbeddings();
  }

  async initialize(): Promise<void> {
    const schema = this.useVectors ? SCHEMA_WITH_VECTORS : SCHEMA_TEXT_ONLY;
    this.db = await create({ schema }) as AnyOrama;

    const persisted = await loadData(this.persistenceConfig);
    if (persisted) {
      for (const [id, memory] of Object.entries(persisted.memories)) {
        const mem = memory as Memory;
        this.memories.set(id, mem);
        await this.insertToOrama(mem);
      }

    }
  }

  private async insertToOrama(memory: Memory): Promise<void> {
    if (!this.db) throw new Error("Store not initialized");

    const doc: OramaDoc = {
      id: memory.id,
      content: memory.content,
      summary: memory.summary || "",
      containerTag: memory.containerTag,
      metadataJson: JSON.stringify(memory.metadata || {}),
      createdAt: memory.createdAt,
      updatedAt: memory.updatedAt,
    };

    if (this.useVectors && memory.embedding && memory.embedding.length > 0) {
      doc.embedding = memory.embedding;
    }

    await insert(this.db, doc);
  }

  private scheduleSave(): void {
    if (this.saveDebounceTimer) {
      clearTimeout(this.saveDebounceTimer);
    }
    this.saveDebounceTimer = setTimeout(() => this.persistToDisk(), 1000);
  }

  private async persistToDisk(): Promise<void> {
    const data = createEmptyData();
    data.memories = Object.fromEntries(this.memories);
    data.updatedAt = Date.now();
    await saveData(data, this.persistenceConfig);
  }

  async add(
    content: string,
    containerTag: string,
    metadata?: MemoryMetadata
  ): Promise<AddMemoryResult> {
    if (!this.db) throw new Error("Store not initialized");

    const id = `mem_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const embedding = this.useVectors ? await this.embeddings.embed(content) : undefined;
    const now = Date.now();

    const memory: Memory = {
      id,
      content,
      containerTag,
      metadata,
      embedding,
      createdAt: now,
      updatedAt: now,
    };

    this.memories.set(id, memory);
    await this.insertToOrama(memory);
    this.scheduleSave();

    return { id, success: true };
  }

  async search(
    query: string,
    containerTag: string,
    options: SearchOptions = {}
  ): Promise<SearchResult[]> {
    if (!this.db) throw new Error("Store not initialized");

    const { limit = 5, threshold = this.config.similarityThreshold || 0.6 } = options;

    if (this.useVectors) {
      const queryEmbedding = await this.embeddings.embed(query);

      const results: Results<OramaDoc> = await search(this.db, {
        term: query,
        mode: "hybrid",
        vector: {
          value: queryEmbedding,
          property: "embedding",
        },
        where: {
          containerTag: containerTag,
        },
        limit,
        similarity: threshold,
      });

      return results.hits.map((hit: any) => ({
        id: hit.document.id,
        content: hit.document.content,
        summary: hit.document.summary || undefined,
        similarity: hit.score,
        metadata: hit.document.metadataJson ? JSON.parse(hit.document.metadataJson) : undefined,
      }));
    }

    const results: Results<OramaDoc> = await search(this.db, {
      term: query,
      where: {
        containerTag: containerTag,
      },
      limit,
    });

    return results.hits.map((hit: any) => ({
      id: hit.document.id,
      content: hit.document.content,
      summary: hit.document.summary || undefined,
      similarity: hit.score,
      metadata: hit.document.metadataJson ? JSON.parse(hit.document.metadataJson) : undefined,
    }));
  }

  async list(containerTag: string, limit: number = 20): Promise<Memory[]> {
    const memories = Array.from(this.memories.values())
      .filter((m) => m.containerTag === containerTag)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, limit);

    return memories;
  }

  async get(id: string): Promise<Memory | null> {
    return this.memories.get(id) || null;
  }

  async delete(id: string): Promise<boolean> {
    if (!this.db) throw new Error("Store not initialized");

    const memory = this.memories.get(id);
    if (!memory) return false;

    await remove(this.db, id);
    this.memories.delete(id);
    this.scheduleSave();

    return true;
  }

  async getProfile(containerTag: string, _query?: string): Promise<Profile> {
    const memories = await this.list(containerTag, 50);

    const facts = memories
      .filter((m) => m.metadata?.type === "preference" || m.metadata?.type === "learned-pattern")
      .map((m) => m.content)
      .slice(0, 10);

    return { facts, containerTag };
  }

  async count(containerTag?: string): Promise<number> {
    if (containerTag) {
      return Array.from(this.memories.values()).filter((m) => m.containerTag === containerTag).length;
    }
    return this.memories.size;
  }

  async close(): Promise<void> {
    if (this.saveDebounceTimer) {
      clearTimeout(this.saveDebounceTimer);
    }
    await this.persistToDisk();
  }
}

export async function createMemoryStore(config: MemoryStoreConfig = {}): Promise<MemoryStore> {
  const store = new MemoryStore(config);
  await store.initialize();
  return store;
}
