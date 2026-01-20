/**
 * Local embeddings using Transformers.js
 * No external API calls - runs completely locally
 */

import type { EmbeddingProvider } from "./types.js";

// Lazy load transformers to avoid startup delay
let pipeline: any = null;
let extractor: any = null;

const DEFAULT_MODEL = "Xenova/all-MiniLM-L6-v2"; // 384 dimensions, fast, good quality
const DIMENSIONS = 384;

async function getExtractor(model: string = DEFAULT_MODEL) {
  if (extractor) return extractor;

  if (!pipeline) {
    const transformers = await import("@huggingface/transformers");
    pipeline = transformers.pipeline;
  }

  const originalConsole = {
    log: console.log,
    warn: console.warn,
    error: console.error,
    info: console.info,
    debug: console.debug,
  };
  console.log = () => {};
  console.warn = () => {};
  console.error = () => {};
  console.info = () => {};
  console.debug = () => {};

  try {
    extractor = await pipeline("feature-extraction", model, {
      quantized: true,
    });
  } finally {
    console.log = originalConsole.log;
    console.warn = originalConsole.warn;
    console.error = originalConsole.error;
    console.info = originalConsole.info;
    console.debug = originalConsole.debug;
  }

  return extractor;
}

function normalizeVector(vector: number[]): number[] {
  const norm = Math.sqrt(vector.reduce((sum, val) => sum + val * val, 0));
  if (norm === 0) return vector;
  return vector.map((val) => val / norm);
}

/**
 * Creates a local embedding provider using Transformers.js
 */
export function createLocalEmbeddings(
  model: string = DEFAULT_MODEL
): EmbeddingProvider {
  return {
    dimensions: DIMENSIONS,

    async embed(text: string): Promise<number[]> {
      const ext = await getExtractor(model);
      const output = await ext(text, { pooling: "mean", normalize: true });
      // Output is a Tensor, convert to array
      const embedding = Array.from(output.data as Float32Array);
      return normalizeVector(embedding);
    },

    async embedBatch(texts: string[]): Promise<number[][]> {
      const ext = await getExtractor(model);
      const results: number[][] = [];

      // Process in sequence to avoid memory issues
      for (const text of texts) {
        const output = await ext(text, { pooling: "mean", normalize: true });
        const embedding = Array.from(output.data as Float32Array);
        results.push(normalizeVector(embedding));
      }

      return results;
    },
  };
}

/**
 * No-op embedding provider for full-text only mode
 */
export function createNoOpEmbeddings(): EmbeddingProvider {
  return {
    dimensions: 0,
    async embed(_text: string): Promise<number[]> {
      return [];
    },
    async embedBatch(texts: string[]): Promise<number[][]> {
      return texts.map(() => []);
    },
  };
}

export { DEFAULT_MODEL, DIMENSIONS };
