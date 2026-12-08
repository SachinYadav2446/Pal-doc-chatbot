# Pal — Document-Grounded RAG Chatbot

A standalone full-stack **Retrieval-Augmented Generation (RAG)** web application extracted and evolved from BrightCode's **Pal** assistant. Upload `.pdf`, `.txt`, `.md`, `.json`, or `.csv` files (or paste notes), and Pal answers questions grounded in your documents with **live SSE streaming** and **source citations**.

## Architecture

```mermaid
flowchart LR
  User["Browser (React + Vite)"] -->|Upload / Paste Docs| DocsAPI["/api/documents"]
  DocsAPI -->|PDF & Text Chunking| Embedder["Xenova/all-MiniLM-L6-v2"]
  Embedder -->|Persist Chunks + Vectors| Store["server/data/documents.json"]
  User -->|POST /api/chat/stream SSE| ChatAPI["/api/chat/stream"]
  ChatAPI -->|Hybrid Search: 0.75 Cosine + 0.25 Keyword| Store
  ChatAPI -->|Top-K Context| LLM["Gemini / Groq / OpenAI / Ollama / Local Extractive"]
  LLM -->|Streamed Tokens + Citations| User
```

## Key Features
- **Document Ingestion & Preview**: Supports `.pdf` (with line/space-preserving extraction), `.txt`, `.md`, `.json`, `.csv`, `.log`, and pasted text. Includes an in-app chunk preview modal.
- **Word-Boundary Overlapping Chunking**: Splits documents into ~600-char chunks with ~100-char overlap snapped to word/sentence boundaries.
- **Hybrid Local Retrieval**: Combines `Xenova/all-MiniLM-L6-v2` semantic embeddings (cosine similarity) with stopword-filtered keyword overlap scoring.
- **Streaming Multi-Provider Inference**: Streams answers over Server-Sent Events (`POST /api/chat/stream`) using **Google Gemini**, **Groq**, **OpenAI**, **local Ollama** (auto-detected), or a zero-API-key **Local Extractive** fallback.
- **Source Citations & Filtering**: Every answer includes expandable source excerpts with match percentages, and users can toggle which documents are included in search.

## Getting Started

### Local Development
1. **Install dependencies**:
   ```bash
   npm install
   npm run install:all
   ```
2. **Optional environment config**:
   Copy `server/.env.example` to `server/.env` if you want to set server-side `GEMINI_API_KEY`, `GROQ_API_KEY`, or `OPENAI_API_KEY` (you can also configure keys directly in the UI **Settings** modal).
3. **Run dev servers**:
   ```bash
   npm run dev
   ```
   - Frontend: `http://localhost:5173`
   - Backend: `http://localhost:5000`

### Run Tests & Retrieval Eval
```bash
npm test
```

### Run with Docker
```bash
docker compose up --build
```
Then open `http://localhost:5000`.
