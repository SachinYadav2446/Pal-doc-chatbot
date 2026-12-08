require('dotenv').config();
const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const axios = require('axios');
const { initEmbedder, isEmbedderReady, getEmbedderError } = require('./embedder');
const documentsAPI = require('./documentsAPI');
const chatbotAPI = require('./chatbotAPI');

const app = express();
const PORT = process.env.PORT || 5000;

app.use(
  cors({
    origin: process.env.CLIENT_ORIGIN || '*',
  })
);
app.use(express.json({ limit: '5mb' }));

app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    embedderReady: isEmbedderReady(),
    embedderError: getEmbedderError(),
    mode: process.env.GEMINI_API_KEY
      ? 'gemini'
      : process.env.GROQ_API_KEY
        ? 'groq'
        : process.env.OPENAI_API_KEY
          ? 'openai'
          : 'local',
  });
});

app.get('/api/ollama/models', async (req, res) => {
  const baseUrl = (req.query.url || process.env.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/$/, '');
  try {
    const { data } = await axios.get(`${baseUrl}/api/tags`, { timeout: 1500 });
    const models = (data?.models || []).map((m) => m.name);
    return res.json({ available: true, models });
  } catch {
    return res.json({ available: false, models: [] });
  }
});

app.use('/api/documents', documentsAPI);
app.use('/api/chat', chatbotAPI);

// Serve built client in production / Docker when client/dist exists
const clientDist = path.join(__dirname, '..', 'client', 'dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

app.listen(PORT, () => {
  console.log(`[Pal] Document Chatbot server running on http://localhost:${PORT}`);
  initEmbedder();
});
