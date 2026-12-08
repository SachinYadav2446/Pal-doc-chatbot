const fs = require('fs');
const path = require('path');
const pdfParse = require('pdf-parse');
const { v4: uuidv4 } = require('uuid');
const { getEmbedding } = require('./embedder');

const DATA_DIR = path.join(__dirname, 'data');
const STORE_FILE = path.join(DATA_DIR, 'documents.json');

const SUPPORTED_EXTENSIONS = new Set(['.txt', '.md', '.markdown', '.json', '.csv', '.log', '.pdf']);

let documents = []; // { id, title, sourceType, createdAt, charCount, chunkCount, preview, chunks: [{ id, index, text, embedding }] }

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function loadStore() {
  try {
    if (fs.existsSync(STORE_FILE)) {
      const raw = fs.readFileSync(STORE_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        documents = parsed;
        console.log(`[Pal] Loaded ${documents.length} document(s) from disk.`);
      }
    }
  } catch (err) {
    console.error('[Pal] Failed to load document store:', err.message);
    documents = [];
  }
}

function saveStore() {
  try {
    ensureDataDir();
    fs.writeFileSync(STORE_FILE, JSON.stringify(documents), 'utf8');
  } catch (err) {
    console.error('[Pal] Failed to save document store:', err.message);
  }
}

/**
 * Custom PDF page renderer that preserves spaces between text runs on the same line
 * and inserts newlines when vertical position changes.
 */
function renderPdfPage(pageData) {
  return pageData.getTextContent({ normalizeWhitespace: false }).then((textContent) => {
    let lastY = null;
    let text = '';
    for (const item of textContent.items) {
      const y = item.transform ? item.transform[5] : null;
      if (lastY !== null && y !== null && Math.abs(lastY - y) > 2) {
        text += '\n';
      } else if (text.length > 0 && !text.endsWith(' ') && !text.endsWith('\n') && !item.str.startsWith(' ')) {
        text += ' ';
      }
      text += item.str;
      lastY = y;
    }
    return text;
  });
}

/**
 * Splits text into overlapping chunks, snapping both start and end to clean word/sentence boundaries
 * so chunks never begin or end mid-word.
 */
function chunkText(rawText, maxChunkSize = 600, overlap = 100) {
  const normalized = rawText
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (!normalized) return [];
  if (normalized.length <= maxChunkSize) return [normalized];

  const chunks = [];
  let start = 0;

  while (start < normalized.length) {
    let end = Math.min(start + maxChunkSize, normalized.length);

    if (end < normalized.length) {
      const slice = normalized.slice(start, end);
      const breakCandidates = [
        slice.lastIndexOf('\n\n'),
        slice.lastIndexOf('. '),
        slice.lastIndexOf('? '),
        slice.lastIndexOf('! '),
        slice.lastIndexOf('\n'),
        slice.lastIndexOf(' '),
      ];
      const minAcceptable = Math.floor(maxChunkSize * 0.45);
      const bestBreak = breakCandidates.find((idx) => idx >= minAcceptable);
      if (bestBreak !== undefined && bestBreak > 0) {
        end = start + bestBreak + 1;
      }
    }

    const chunk = normalized.slice(start, end).trim();
    if (chunk) {
      chunks.push(chunk);
    }

    if (end >= normalized.length) break;

    // Step back by overlap, then snap forward to the next word/line boundary so we never start mid-word.
    let nextStart = Math.max(end - overlap, start + 1);
    while (
      nextStart < end &&
      normalized[nextStart] !== ' ' &&
      normalized[nextStart] !== '\n'
    ) {
      nextStart += 1;
    }
    while (
      nextStart < normalized.length &&
      (normalized[nextStart] === ' ' || normalized[nextStart] === '\n')
    ) {
      nextStart += 1;
    }

    start = nextStart < end ? nextStart : end;
  }

  return chunks;
}

async function extractTextFromFile(file) {
  const ext = path.extname(file.originalname || '').toLowerCase();
  if (!SUPPORTED_EXTENSIONS.has(ext)) {
    throw new Error(`Unsupported file type "${ext}". Supported: ${Array.from(SUPPORTED_EXTENSIONS).join(', ')}`);
  }

  if (ext === '.pdf') {
    const parsed = await pdfParse(file.buffer, { pagerender: renderPdfPage });
    return parsed.text || '';
  }

  const text = file.buffer.toString('utf8');
  if (ext === '.json') {
    try {
      return JSON.stringify(JSON.parse(text), null, 2);
    } catch {
      return text;
    }
  }
  return text;
}

async function addDocument({ title, content, sourceType = 'text' }) {
  const cleanTitle = (title || 'Untitled Document').trim();
  const cleanContent = (content || '').trim();

  if (!cleanContent) {
    throw new Error('Document content is empty.');
  }

  const textChunks = chunkText(cleanContent);
  if (textChunks.length === 0) {
    throw new Error('Could not extract readable text from the document.');
  }

  const embeddedChunks = [];
  for (let i = 0; i < textChunks.length; i++) {
    const text = textChunks[i];
    const embedding = await getEmbedding(text);
    embeddedChunks.push({
      id: `${i + 1}`,
      index: i,
      text,
      embedding,
    });
  }

  const doc = {
    id: uuidv4(),
    title: cleanTitle,
    sourceType,
    createdAt: new Date().toISOString(),
    charCount: cleanContent.length,
    chunkCount: embeddedChunks.length,
    preview: cleanContent.slice(0, 160) + (cleanContent.length > 160 ? '...' : ''),
    chunks: embeddedChunks,
  };

  documents.unshift(doc);
  saveStore();
  return toPublicDocument(doc);
}

function toPublicDocument(doc) {
  return {
    id: doc.id,
    title: doc.title,
    sourceType: doc.sourceType,
    createdAt: doc.createdAt,
    charCount: doc.charCount,
    chunkCount: doc.chunkCount,
    preview: doc.preview,
  };
}

function listDocuments() {
  return documents.map(toPublicDocument);
}

function getDocumentDetail(id) {
  const doc = documents.find((d) => d.id === id);
  if (!doc) return null;
  return {
    ...toPublicDocument(doc),
    chunks: doc.chunks.map((c) => ({ id: c.id, index: c.index, text: c.text })),
  };
}

function deleteDocument(id) {
  const before = documents.length;
  documents = documents.filter((doc) => doc.id !== id);
  if (documents.length === before) return false;
  saveStore();
  return true;
}

function clearDocuments() {
  documents = [];
  saveStore();
}

function getSearchableChunks(documentIds) {
  const filterSet = Array.isArray(documentIds) && documentIds.length > 0
    ? new Set(documentIds)
    : null;

  const result = [];
  for (const doc of documents) {
    if (filterSet && !filterSet.has(doc.id)) continue;
    for (const chunk of doc.chunks) {
      result.push({
        documentId: doc.id,
        documentTitle: doc.title,
        chunkId: chunk.id,
        index: chunk.index,
        text: chunk.text,
        embedding: chunk.embedding,
      });
    }
  }
  return result;
}

loadStore();

module.exports = {
  SUPPORTED_EXTENSIONS,
  chunkText,
  extractTextFromFile,
  addDocument,
  listDocuments,
  getDocumentDetail,
  deleteDocument,
  clearDocuments,
  getSearchableChunks,
};
