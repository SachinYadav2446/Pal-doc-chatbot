const express = require('express');
const axios = require('axios');
const { getEmbedding, cosineSimilarity } = require('./embedder');
const { getSearchableChunks, listDocuments } = require('./documentStore');

const router = express.Router();

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'could',
  'should', 'may', 'might', 'can', 'to', 'of', 'in', 'for', 'on', 'with',
  'at', 'by', 'from', 'as', 'into', 'through', 'about', 'what', 'which',
  'who', 'whom', 'this', 'that', 'these', 'those', 'i', 'me', 'my', 'we',
  'our', 'you', 'your', 'it', 'its', 'they', 'them', 'their', 'and', 'or',
  'but', 'if', 'not', 'no', 'so', 'than', 'too', 'very', 'just', 'how',
  'why', 'when', 'where', 'tell', 'explain', 'give', 'show',
]);

const GREETING_REGEX = /^(hi|hello|hey|yo|sup|greetings|good morning|good afternoon|good evening)[!.\s]*$/i;
const BROAD_QUERY_REGEX = /\b(who is|summarize|summary|overview|about|key points|highlights|main|explain this|what is this)\b/i;

function tokenize(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9+#.-]+/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length > 1 && !STOP_WORDS.has(token));
}

function keywordOverlapScore(queryTokens, text) {
  if (queryTokens.length === 0) return 0;
  const lowerText = text.toLowerCase();
  let matches = 0;
  for (const token of queryTokens) {
    if (lowerText.includes(token)) {
      matches += 1;
    }
  }
  return matches / queryTokens.length;
}

/**
 * Improved local extractive answerer: ranks lines/sentences from top chunks,
 * avoids raw mid-word fragments, and formats cleanly in Markdown.
 */
function buildLocalAnswer(query, topChunks) {
  const queryTokens = tokenize(query);
  const candidates = [];

  for (const chunk of topChunks) {
    const lines = chunk.text
      .split(/\n+/)
      .map((l) => l.trim())
      .filter((l) => l.length > 20);

    for (const line of lines) {
      const kwScore = keywordOverlapScore(queryTokens, line);
      const combined = kwScore * 0.65 + chunk.score * 0.35;
      candidates.push({ line, score: combined });
    }
  }

  if (candidates.length === 0) {
    return topChunks[0].text;
  }

  candidates.sort((a, b) => b.score - a.score);

  const selected = [];
  const seen = new Set();
  for (const item of candidates) {
    const norm = item.line.toLowerCase();
    if (seen.has(norm)) continue;
    seen.add(norm);
    selected.push(`- ${item.line}`);
    if (selected.length >= 5) break;
  }

  return `Here is what I found in your documents:\n\n${selected.join('\n')}`;
}

function formatHistoryForPrompt(messages) {
  return messages
    .slice(-6, -1)
    .map((m) => `${m.type === 'user' ? 'User' : 'Pal'}: ${m.text}`)
    .join('\n');
}

async function callGemini(apiKey, systemPrompt, userPrompt) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${apiKey}`;
  const { data } = await axios.post(
    url,
    {
      contents: [{ parts: [{ text: `${systemPrompt}\n\n${userPrompt}` }] }],
    },
    { timeout: 20000 }
  );
  return data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || null;
}

async function callOpenAICompatible(endpoint, apiKey, model, systemPrompt, userPrompt) {
  const { data } = await axios.post(
    endpoint,
    {
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      temperature: 0.2,
    },
    {
      headers: { Authorization: `Bearer ${apiKey}` },
      timeout: 20000,
    }
  );
  return data?.choices?.[0]?.message?.content?.trim() || null;
}

async function callOllama(baseUrl, model, systemPrompt, userPrompt) {
  const cleanUrl = (baseUrl || 'http://127.0.0.1:11434').replace(/\/$/, '');
  const { data } = await axios.post(
    `${cleanUrl}/api/chat`,
    {
      model: model || 'llama3.2',
      stream: false,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    },
    { timeout: 45000 }
  );
  return data?.message?.content?.trim() || null;
}

function buildPrompts(query, topChunks, messages) {
  const contextText = topChunks
    .map((c, idx) => `[Source ${idx + 1}: ${c.documentTitle}]\n${c.text}`)
    .join('\n\n');

  const historyText = formatHistoryForPrompt(messages);

  const systemPrompt =
    'You are Pal, a helpful document Q&A assistant. Answer the user question using ONLY the provided document excerpts. ' +
    'Format your answer clearly using Markdown (bullet points, bold key terms) when helpful. ' +
    'If the excerpts do not contain the answer, clearly say so.';

  const userPrompt = `${historyText ? `Recent Conversation:\n${historyText}\n\n` : ''}Document Excerpts:\n${contextText}\n\nUser Question: ${query}`;
  return { systemPrompt, userPrompt };
}

function resolveProviderConfig(aiConfig = {}) {
  const requested = aiConfig.provider || 'auto';
  const geminiKey = requested === 'gemini' ? aiConfig.apiKey || process.env.GEMINI_API_KEY : process.env.GEMINI_API_KEY;
  const groqKey = requested === 'groq' ? aiConfig.apiKey || process.env.GROQ_API_KEY : process.env.GROQ_API_KEY;
  const openaiKey = requested === 'openai' ? aiConfig.apiKey || process.env.OPENAI_API_KEY : process.env.OPENAI_API_KEY;

  if (requested === 'local') return { provider: 'local' };
  if ((requested === 'gemini' || requested === 'auto') && geminiKey) {
    return { provider: 'gemini', apiKey: geminiKey };
  }
  if ((requested === 'groq' || requested === 'auto') && groqKey) {
    return { provider: 'groq', apiKey: groqKey };
  }
  if ((requested === 'openai' || requested === 'auto') && openaiKey) {
    return { provider: 'openai', apiKey: openaiKey };
  }
  if (requested === 'ollama') {
    return {
      provider: 'ollama',
      ollamaUrl: aiConfig.ollamaUrl || 'http://127.0.0.1:11434',
      ollamaModel: aiConfig.ollamaModel || 'llama3.2',
    };
  }
  return { provider: 'local' };
}

async function generateWithProvider(query, topChunks, messages, aiConfig = {}) {
  const { systemPrompt, userPrompt } = buildPrompts(query, topChunks, messages);
  const resolved = resolveProviderConfig(aiConfig);

  if (resolved.provider === 'gemini') {
    const text = await callGemini(resolved.apiKey, systemPrompt, userPrompt);
    if (text) return { text, providerUsed: 'gemini' };
  } else if (resolved.provider === 'groq') {
    const text = await callOpenAICompatible(
      'https://api.groq.com/openai/v1/chat/completions',
      resolved.apiKey,
      'llama-3.3-70b-versatile',
      systemPrompt,
      userPrompt
    );
    if (text) return { text, providerUsed: 'groq' };
  } else if (resolved.provider === 'openai') {
    const text = await callOpenAICompatible(
      'https://api.openai.com/v1/chat/completions',
      resolved.apiKey,
      'gpt-4o-mini',
      systemPrompt,
      userPrompt
    );
    if (text) return { text, providerUsed: 'openai' };
  } else if (resolved.provider === 'ollama') {
    const text = await callOllama(resolved.ollamaUrl, resolved.ollamaModel, systemPrompt, userPrompt);
    if (text) return { text, providerUsed: `ollama (${resolved.ollamaModel})` };
  }

  return { text: null, providerUsed: 'local' };
}

async function retrieveRelevantChunks(lastUserMessage, documentIds) {
  const chunks = getSearchableChunks(documentIds);
  if (chunks.length === 0) return { chunks: [], relevant: [] };

  const queryEmbedding = await getEmbedding(lastUserMessage);
  const queryTokens = tokenize(lastUserMessage);

  const scored = chunks.map((chunk) => {
    const semantic = queryEmbedding && chunk.embedding
      ? Math.max(0, cosineSimilarity(queryEmbedding, chunk.embedding))
      : 0;
    const keyword = keywordOverlapScore(queryTokens, chunk.text);
    const score = queryEmbedding && chunk.embedding
      ? semantic * 0.75 + keyword * 0.25
      : keyword;

    return { ...chunk, score, semantic, keyword };
  });

  scored.sort((a, b) => b.score - a.score);

  const isBroad = BROAD_QUERY_REGEX.test(lastUserMessage);
  const threshold = isBroad ? 0.12 : 0.18;
  const maxChunks = isBroad ? 5 : 4;

  let relevant = scored.filter((c) => c.score >= threshold).slice(0, maxChunks);
  if (relevant.length === 0 && isBroad) {
    relevant = scored.slice(0, 4);
  }

  return { chunks, relevant };
}

async function streamOpenAICompatible(endpoint, apiKey, model, systemPrompt, userPrompt, onToken) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      stream: true,
      temperature: 0.2,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }),
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data: ') || trimmed === 'data: [DONE]') continue;
      try {
        const json = JSON.parse(trimmed.slice(6));
        const token = json.choices?.[0]?.delta?.content;
        if (token) onToken(token);
      } catch {
        // ignore partial SSE chunks
      }
    }
  }
}

async function streamOllama(baseUrl, model, systemPrompt, userPrompt, onToken) {
  const cleanUrl = (baseUrl || 'http://127.0.0.1:11434').replace(/\/$/, '');
  const response = await fetch(`${cleanUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: model || 'llama3.2',
      stream: true,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }),
  });
  if (!response.ok) {
    throw new Error(`Ollama HTTP ${response.status}`);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const json = JSON.parse(line);
        const token = json.message?.content;
        if (token) onToken(token);
      } catch {
        // ignore partial JSON line
      }
    }
  }
}

async function streamGemini(apiKey, systemPrompt, userPrompt, onToken) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:streamGenerateContent?alt=sse&key=${apiKey}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: `${systemPrompt}\n\n${userPrompt}` }] }],
    }),
  });
  if (!response.ok) {
    throw new Error(`Gemini HTTP ${response.status}`);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data: ')) continue;
      try {
        const json = JSON.parse(trimmed.slice(6));
        const token = json.candidates?.[0]?.content?.parts?.[0]?.text;
        if (token) onToken(token);
      } catch {
        // ignore partial SSE chunk
      }
    }
  }
}

function formatSources(relevant) {
  return relevant.map((c) => ({
    documentId: c.documentId,
    documentTitle: c.documentTitle,
    chunkId: c.chunkId,
    score: Math.round(c.score * 100),
    excerpt: c.text.length > 240 ? `${c.text.slice(0, 240)}...` : c.text,
  }));
}

function sendSSE(res, event, data) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

router.post('/stream', async (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  try {
    const { messages, sessionId = Date.now(), documentIds, aiConfig } = req.body;
    if (!messages || !Array.isArray(messages)) {
      sendSSE(res, 'error', { error: 'Messages array is required.' });
      return res.end();
    }

    const lastUserMessage = messages.filter((m) => m.type === 'user').pop()?.text?.trim() || '';
    if (!lastUserMessage) {
      sendSSE(res, 'error', { error: 'A user message is required.' });
      return res.end();
    }

    const docs = listDocuments();
    if (docs.length === 0) {
      sendSSE(res, 'meta', { sources: [], providerUsed: 'local', sessionId });
      sendSSE(res, 'token', {
        text: "You haven't added any documents yet! Upload a file (`.pdf`, `.txt`, `.md`, `.json`, `.csv`) or paste text in the left panel, and I'll answer questions from it.",
      });
      sendSSE(res, 'done', {});
      return res.end();
    }

    if (GREETING_REGEX.test(lastUserMessage)) {
      sendSSE(res, 'meta', { sources: [], providerUsed: 'local', sessionId });
      sendSSE(res, 'token', {
        text: `Hey! I'm Pal. You currently have **${docs.length}** document${docs.length === 1 ? '' : 's'} loaded. Ask me anything about ${docs.length === 1 ? 'it' : 'them'}!`,
      });
      sendSSE(res, 'done', {});
      return res.end();
    }

    const { chunks, relevant } = await retrieveRelevantChunks(lastUserMessage, documentIds);
    if (chunks.length === 0) {
      sendSSE(res, 'meta', { sources: [], providerUsed: 'local', sessionId });
      sendSSE(res, 'token', {
        text: 'No searchable content was found in the selected documents. Try selecting at least one document in the sidebar.',
      });
      sendSSE(res, 'done', {});
      return res.end();
    }

    if (relevant.length === 0) {
      sendSSE(res, 'meta', { sources: [], providerUsed: 'local', sessionId });
      sendSSE(res, 'token', {
        text: "I couldn't find a strong match for that in your uploaded documents. Try rephrasing your question or using keywords from the document.",
      });
      sendSSE(res, 'done', {});
      return res.end();
    }

    const sources = formatSources(relevant);
    const resolved = resolveProviderConfig(aiConfig);
    const { systemPrompt, userPrompt } = buildPrompts(lastUserMessage, relevant, messages);

    sendSSE(res, 'meta', { sources, providerUsed: resolved.provider, sessionId });

    let streamedAny = false;
    let warning = null;

    if (resolved.provider !== 'local') {
      try {
        const onToken = (token) => {
          streamedAny = true;
          sendSSE(res, 'token', { text: token });
        };

        if (resolved.provider === 'gemini') {
          await streamGemini(resolved.apiKey, systemPrompt, userPrompt, onToken);
        } else if (resolved.provider === 'groq') {
          await streamOpenAICompatible(
            'https://api.groq.com/openai/v1/chat/completions',
            resolved.apiKey,
            'llama-3.3-70b-versatile',
            systemPrompt,
            userPrompt,
            onToken
          );
        } else if (resolved.provider === 'openai') {
          await streamOpenAICompatible(
            'https://api.openai.com/v1/chat/completions',
            resolved.apiKey,
            'gpt-4o-mini',
            systemPrompt,
            userPrompt,
            onToken
          );
        } else if (resolved.provider === 'ollama') {
          await streamOllama(resolved.ollamaUrl, resolved.ollamaModel, systemPrompt, userPrompt, onToken);
        }
      } catch (err) {
        console.warn('[Pal] Stream fallback to local mode:', err.message);
        warning = `AI provider error (${err.message}); fell back to local extractive mode.`;
      }
    }

    if (!streamedAny) {
      const localAnswer = buildLocalAnswer(lastUserMessage, relevant);
      sendSSE(res, 'token', { text: localAnswer });
    }

    sendSSE(res, 'done', { warning });
    return res.end();
  } catch (err) {
    console.error('[Pal] Stream error:', err);
    sendSSE(res, 'error', { error: 'Something went wrong while searching your documents.' });
    return res.end();
  }
});

router.post('/', async (req, res) => {
  try {
    const { messages, sessionId = Date.now(), documentIds, aiConfig } = req.body;

    if (!messages || !Array.isArray(messages)) {
      return res.status(400).json({ error: 'Messages array is required.' });
    }

    const lastUserMessage = messages.filter((m) => m.type === 'user').pop()?.text?.trim() || '';
    if (!lastUserMessage) {
      return res.status(400).json({ error: 'A user message is required.' });
    }

    const docs = listDocuments();
    if (docs.length === 0) {
      return res.json({
        text: "You haven't added any documents yet! Upload a file (`.pdf`, `.txt`, `.md`, `.json`, `.csv`) or paste text in the left panel, and I'll answer questions from it.",
        sources: [],
        providerUsed: 'local',
        sessionId,
      });
    }

    if (GREETING_REGEX.test(lastUserMessage)) {
      return res.json({
        text: `Hey! I'm Pal. You currently have **${docs.length}** document${docs.length === 1 ? '' : 's'} loaded. Ask me anything about ${docs.length === 1 ? 'it' : 'them'}!`,
        sources: [],
        providerUsed: 'local',
        sessionId,
      });
    }

    const { chunks, relevant } = await retrieveRelevantChunks(lastUserMessage, documentIds);
    if (chunks.length === 0) {
      return res.json({
        text: 'No searchable content was found in the selected documents. Try selecting at least one document in the sidebar.',
        sources: [],
        providerUsed: 'local',
        sessionId,
      });
    }

    if (relevant.length === 0) {
      return res.json({
        text: "I couldn't find a strong match for that in your uploaded documents. Try rephrasing your question or using keywords from the document.",
        sources: [],
        providerUsed: 'local',
        sessionId,
      });
    }

    let answer = null;
    let providerUsed = 'local';
    let warning = null;

    try {
      const result = await generateWithProvider(lastUserMessage, relevant, messages, aiConfig);
      answer = result.text;
      providerUsed = result.providerUsed;
    } catch (llmErr) {
      console.warn('[Pal] LLM fallback to local mode:', llmErr.message);
      warning = `AI provider error (${llmErr.response?.data?.error?.message || llmErr.message}); fell back to local extractive mode.`;
    }

    if (!answer) {
      answer = buildLocalAnswer(lastUserMessage, relevant);
    }

    return res.json({
      text: answer,
      sources: formatSources(relevant),
      providerUsed,
      warning,
      sessionId,
    });
  } catch (err) {
    console.error('[Pal] Chat error:', err);
    return res.status(500).json({
      error: 'Something went wrong while searching your documents.',
      sessionId: Date.now(),
    });
  }
});

router._helpers = { tokenize, keywordOverlapScore, buildLocalAnswer };

module.exports = router;
