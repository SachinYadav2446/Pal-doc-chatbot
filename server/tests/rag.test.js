const test = require('node:test');
const assert = require('node:assert/strict');
const { chunkText } = require('../documentStore');
const { cosineSimilarity } = require('../embedder');
const chatbotAPI = require('../chatbotAPI');

const { tokenize, keywordOverlapScore, buildLocalAnswer } = chatbotAPI._helpers;

test('chunkText keeps short text as a single chunk', () => {
  const chunks = chunkText('Short document about machine learning.', 500, 100);
  assert.equal(chunks.length, 1);
  assert.equal(chunks[0], 'Short document about machine learning.');
});

test('chunkText never starts overlapping chunks mid-word', () => {
  const sample = Array.from({ length: 40 }, (_, i) => `sentence${i} uses Python, PyTorch, and FastAPI for scalable applications.`).join(' ');
  const chunks = chunkText(sample, 220, 60);
  assert.ok(chunks.length > 2, 'Expected multiple chunks');

  for (let i = 1; i < chunks.length; i++) {
    const firstWord = chunks[i].split(/\s+/)[0];
    assert.ok(
      /^(sentence\d+|uses|Python,|PyTorch,|and|FastAPI|for|scalable|applications\.)$/.test(firstWord),
      `Chunk ${i} started with partial word "${firstWord}"`
    );
  }
});

test('cosineSimilarity computes exact values for identical and orthogonal vectors', () => {
  assert.ok(Math.abs(cosineSimilarity([1, 0, 1], [1, 0, 1]) - 1) < 1e-9);
  assert.equal(cosineSimilarity([1, 0, 0], [0, 1, 0]), 0);
});

test('tokenize removes stop words and preserves technical terms', () => {
  const tokens = tokenize('What is the tech stack of NovaCloud?');
  assert.ok(tokens.includes('tech'));
  assert.ok(tokens.includes('stack'));
  assert.ok(tokens.includes('novacloud'));
  assert.ok(!tokens.includes('what'));
  assert.ok(!tokens.includes('is'));
});

test('buildLocalAnswer formats clean Markdown bullets without duplicates', () => {
  const answer = buildLocalAnswer('What is the refund policy?', [
    {
      documentTitle: 'Policy.txt',
      score: 0.8,
      text: 'Refunds are available within 30 days of purchase.\nRefunds are available within 30 days of purchase.\nSupport hours are 9am to 5pm IST.',
    },
  ]);
  assert.ok(answer.includes('- Refunds are available within 30 days of purchase.'));
  assert.equal(answer.match(/Refunds are available/g).length, 1);
});

test('Retrieval Hit@3 evaluation on multi-document corpus', () => {
  const corpus = [
    {
      documentTitle: 'Pricing',
      text: 'Pro Plan costs $29/month per seat with unlimited projects and 2 TB bandwidth.',
    },
    {
      documentTitle: 'Tech Stack',
      text: 'The control plane uses Go and gRPC, while telemetry is stored in ClickHouse.',
    },
    {
      documentTitle: 'Security',
      text: 'P1 production outages must be acknowledged within 10 minutes and updated within 20 minutes.',
    },
    {
      documentTitle: 'Leave Policy',
      text: 'Employees receive 24 days of paid time off (PTO) per year plus 12 public holidays.',
    },
  ];

  const evalCases = [
    { query: 'What database stores telemetry and logs?', expectedDoc: 'Tech Stack' },
    { query: 'How much does the Pro Plan cost?', expectedDoc: 'Pricing' },
    { query: 'What is the P1 outage response time?', expectedDoc: 'Security' },
    { query: 'How many PTO days do employees get?', expectedDoc: 'Leave Policy' },
  ];

  let hits = 0;
  for (const tc of evalCases) {
    const qTokens = tokenize(tc.query);
    const ranked = corpus
      .map((doc) => ({ ...doc, score: keywordOverlapScore(qTokens, doc.text) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);

    if (ranked.some((r) => r.documentTitle === tc.expectedDoc && r.score > 0)) {
      hits += 1;
    }
  }

  const hitAt3 = hits / evalCases.length;
  assert.equal(hitAt3, 1, `Expected 100% Hit@3, got ${hitAt3 * 100}%`);
});
