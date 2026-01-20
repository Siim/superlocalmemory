/**
 * Core types for superlocalmemory
 */

export interface Memory {
  id: string;
  content: string;
  summary?: string;
  containerTag: string;
  metadata?: MemoryMetadata;
  embedding?: number[];
  createdAt: number;
  updatedAt: number;
}

export interface MemoryMetadata {
  type?: MemoryType;
  scope?: MemoryScope;
  source?: string;
  [key: string]: string | number | boolean | undefined;
}

export type MemoryType =
  | "project-config"
  | "architecture"
  | "error-solution"
  | "preference"
  | "learned-pattern"
  | "conversation"
  | "general";

export type MemoryScope = "user" | "project";

export interface SearchOptions {
  limit?: number;
  threshold?: number;
  mode?: "vector" | "fulltext" | "hybrid";
}

export interface SearchResult {
  id: string;
  content: string;
  summary?: string;
  similarity: number;
  metadata?: MemoryMetadata;
}

export interface Profile {
  facts: string[];
  containerTag: string;
}

export interface AddMemoryResult {
  id: string;
  success: boolean;
}

export interface MemoryStoreConfig {
  dataPath?: string;
  embeddingModel?: string;
  similarityThreshold?: number;
}

export interface EmbeddingProvider {
  embed(text: string): Promise<number[]>;
  embedBatch(texts: string[]): Promise<number[][]>;
  readonly dimensions: number;
}
