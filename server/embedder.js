const { pipeline } = require('@xenova/transformers');

let embedder = null;
let initPromise = null;
let embedderError = null;

/**
 * Lazily loads the local MiniLM embedding pipeline once.
 */
async function initEmbedder() {
  if (embedder) return embedder;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      console.log('[Pal] Loading semantic embedder (Xenova/all-MiniLM-L6-v2)...');
      embedder = await pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2');
      embedderError = null;
      console.log('[Pal] Semantic embedder ready.');
      return embedder;
    } catch (err) {
      embedderError = err.message;
      console.error('[Pal] Failed to load embedder:', err.message);
      return null;
    }
  })();

  return initPromise;
}

function isEmbedderReady() {
  return Boolean(embedder);
}

function getEmbedderError() {
  return embedderError;
}

async function getEmbedding(text) {
  const model = await initEmbedder();
  if (!model) return null;

  try {
    const output = await model(text, { pooling: 'mean', normalize: true });
    return Array.from(output.data);
  } catch (err) {
    console.error('[Pal] Embedding error:', err.message);
    return null;
  }
}

function cosineSimilarity(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

module.exports = {
  initEmbedder,
  isEmbedderReady,
  getEmbedderError,
  getEmbedding,
  cosineSimilarity,
};
