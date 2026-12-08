const express = require('express');
const multer = require('multer');
const {
  extractTextFromFile,
  addDocument,
  listDocuments,
  getDocumentDetail,
  deleteDocument,
  clearDocuments,
} = require('./documentStore');

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB
});

router.get('/', (req, res) => {
  res.json({ documents: listDocuments() });
});

router.get('/:id', (req, res) => {
  const doc = getDocumentDetail(req.params.id);
  if (!doc) {
    return res.status(404).json({ error: 'Document not found.' });
  }
  return res.json({ document: doc });
});

router.post('/upload', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Please attach a file to upload.' });
    }

    const content = await extractTextFromFile(req.file);
    const title = req.body?.title?.trim() || req.file.originalname;
    const doc = await addDocument({ title, content, sourceType: 'file' });

    return res.status(201).json({ document: doc });
  } catch (err) {
    console.error('[Pal] Upload error:', err.message);
    return res.status(400).json({ error: err.message || 'Failed to process uploaded file.' });
  }
});

router.post('/text', async (req, res) => {
  try {
    const { title, content } = req.body || {};
    if (!content || !content.trim()) {
      return res.status(400).json({ error: 'Document content is required.' });
    }

    const doc = await addDocument({
      title: title?.trim() || 'Pasted Note',
      content,
      sourceType: 'text',
    });

    return res.status(201).json({ document: doc });
  } catch (err) {
    console.error('[Pal] Add text error:', err.message);
    return res.status(400).json({ error: err.message || 'Failed to add text document.' });
  }
});

router.delete('/:id', (req, res) => {
  const deleted = deleteDocument(req.params.id);
  if (!deleted) {
    return res.status(404).json({ error: 'Document not found.' });
  }
  return res.json({ success: true });
});

router.delete('/', (req, res) => {
  clearDocuments();
  return res.json({ success: true });
});

module.exports = router;
