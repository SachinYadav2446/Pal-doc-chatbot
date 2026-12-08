import React, { useEffect, useState } from 'react';
import axios from 'axios';
import DocumentSidebar from './components/DocumentSidebar';
import ChatWindow from './components/ChatWindow';
import SettingsModal from './components/SettingsModal';
import DocumentPreviewModal from './components/DocumentPreviewModal';
import './App.css';

const API_BASE = import.meta.env.VITE_API_URL || '';

const INITIAL_MESSAGE = {
  id: 1,
  type: 'bot',
  text: "Hey! I'm **Pal**. Upload a document (`.pdf`, `.txt`, `.md`, `.json`, `.csv`) or paste your notes in the sidebar, and ask me anything about them.\n\n*Tip: Click the **Settings** icon in the top-right to connect a free **Gemini** or **Groq** API key (or local **Ollama**) for full generative answers!*",
  sources: [],
};

const DEFAULT_AI_CONFIG = {
  provider: 'auto',
  apiKey: '',
  ollamaUrl: 'http://127.0.0.1:11434',
  ollamaModel: 'llama3.2',
};

export default function App() {
  const [documents, setDocuments] = useState([]);
  const [selectedDocIds, setSelectedDocIds] = useState([]);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [sidebarOpenMobile, setSidebarOpenMobile] = useState(false);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [previewDoc, setPreviewDoc] = useState(null);

  const [aiConfig, setAiConfig] = useState(() => {
    try {
      const saved = localStorage.getItem('palAiConfig');
      return saved ? { ...DEFAULT_AI_CONFIG, ...JSON.parse(saved) } : DEFAULT_AI_CONFIG;
    } catch {
      return DEFAULT_AI_CONFIG;
    }
  });

  const [embedderReady, setEmbedderReady] = useState(false);
  const [serverMode, setServerMode] = useState('local');

  const [sessionId] = useState(() => {
    const saved = sessionStorage.getItem('palDocSessionId');
    if (saved) return saved;
    const id = String(Date.now());
    sessionStorage.setItem('palDocSessionId', id);
    return id;
  });

  const [messages, setMessages] = useState(() => {
    try {
      const saved = sessionStorage.getItem('palDocMessages');
      return saved ? JSON.parse(saved) : [INITIAL_MESSAGE];
    } catch {
      return [INITIAL_MESSAGE];
    }
  });

  const [inputValue, setInputValue] = useState('');
  const [isTyping, setIsTyping] = useState(false);

  useEffect(() => {
    sessionStorage.setItem('palDocMessages', JSON.stringify(messages));
  }, [messages]);

  useEffect(() => {
    let timer = null;
    const checkHealth = async () => {
      try {
        const { data } = await axios.get(`${API_BASE}/api/health`);
        setEmbedderReady(Boolean(data.embedderReady));
        if (data.mode) setServerMode(data.mode);
        if (!data.embedderReady) {
          timer = setTimeout(checkHealth, 3000);
        }
      } catch {
        timer = setTimeout(checkHealth, 4000);
      }
    };
    checkHealth();
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    const fetchDocuments = async () => {
      try {
        const { data } = await axios.get(`${API_BASE}/api/documents`);
        const docs = data.documents || [];
        setDocuments(docs);
        setSelectedDocIds(docs.map((d) => d.id));
      } catch (err) {
        console.error('Failed to load documents:', err);
      }
    };
    fetchDocuments();
  }, []);

  const handleSaveAiConfig = (nextConfig) => {
    setAiConfig(nextConfig);
    localStorage.setItem('palAiConfig', JSON.stringify(nextConfig));
  };

  const getActiveProviderLabel = () => {
    if (aiConfig.provider === 'local') return 'Local Extractive';
    if (aiConfig.provider === 'ollama') return `Ollama (${aiConfig.ollamaModel})`;
    if (aiConfig.provider !== 'auto') {
      return aiConfig.apiKey ? `${aiConfig.provider.toUpperCase()} + RAG` : `${aiConfig.provider.toUpperCase()} (No Key)`;
    }
    return serverMode === 'local' ? 'Local RAG Ready' : `${serverMode.toUpperCase()} + RAG`;
  };

  const handleUploadFile = async (file) => {
    setUploadError('');
    setIsUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const { data } = await axios.post(`${API_BASE}/api/documents/upload`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      const newDoc = data.document;
      setDocuments((prev) => [newDoc, ...prev]);
      setSelectedDocIds((prev) => [...prev, newDoc.id]);
    } catch (err) {
      setUploadError(err.response?.data?.error || 'Failed to upload file.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleAddText = async ({ title, content }) => {
    setUploadError('');
    setIsUploading(true);
    try {
      const { data } = await axios.post(`${API_BASE}/api/documents/text`, {
        title,
        content,
      });
      const newDoc = data.document;
      setDocuments((prev) => [newDoc, ...prev]);
      setSelectedDocIds((prev) => [...prev, newDoc.id]);
      return true;
    } catch (err) {
      setUploadError(err.response?.data?.error || 'Failed to add text.');
      return false;
    } finally {
      setIsUploading(false);
    }
  };

  const handlePreviewDoc = async (id) => {
    try {
      const { data } = await axios.get(`${API_BASE}/api/documents/${id}`);
      setPreviewDoc(data.document);
    } catch (err) {
      console.error('Failed to preview document:', err);
    }
  };

  const handleDeleteDoc = async (id) => {
    try {
      await axios.delete(`${API_BASE}/api/documents/${id}`);
      setDocuments((prev) => prev.filter((d) => d.id !== id));
      setSelectedDocIds((prev) => prev.filter((docId) => docId !== id));
    } catch (err) {
      console.error('Failed to delete document:', err);
    }
  };

  const handleClearAll = async () => {
    try {
      await axios.delete(`${API_BASE}/api/documents`);
      setDocuments([]);
      setSelectedDocIds([]);
    } catch (err) {
      console.error('Failed to clear documents:', err);
    }
  };

  const handleToggleDoc = (id) => {
    setSelectedDocIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const sendQuery = async (text) => {
    const trimmed = text.trim();
    if (!trimmed || isTyping) return;

    const userMsg = { id: Date.now(), type: 'user', text: trimmed };
    const updatedMessages = [...messages, userMsg];
    setMessages(updatedMessages);
    setInputValue('');
    setIsTyping(true);

    const botMsgId = Date.now() + 1;
    let botMessageAdded = false;
    let pendingSources = [];

    const ensureBotMessage = () => {
      if (botMessageAdded) return;
      botMessageAdded = true;
      setIsTyping(false);
      setMessages((prev) => [
        ...prev,
        {
          id: botMsgId,
          type: 'bot',
          text: '',
          sources: pendingSources,
          warning: null,
        },
      ]);
    };

    try {
      const response = await fetch(`${API_BASE}/api/chat/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: updatedMessages,
          sessionId,
          documentIds: selectedDocIds,
          aiConfig,
        }),
      });

      if (!response.ok || !response.body) {
        throw new Error(`Server returned HTTP ${response.status}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split('\n\n');
        buffer = frames.pop() || '';

        for (const frame of frames) {
          const lines = frame.split('\n');
          let eventName = 'message';
          let dataLine = '';
          for (const line of lines) {
            if (line.startsWith('event: ')) eventName = line.slice(7).trim();
            if (line.startsWith('data: ')) dataLine = line.slice(6);
          }
          if (!dataLine) continue;

          const payload = JSON.parse(dataLine);
          if (eventName === 'meta') {
            pendingSources = payload.sources || [];
          } else if (eventName === 'token') {
            ensureBotMessage();
            setMessages((prev) =>
              prev.map((m) =>
                m.id === botMsgId ? { ...m, text: m.text + (payload.text || '') } : m
              )
            );
          } else if (eventName === 'done') {
            ensureBotMessage();
            if (payload.warning) {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === botMsgId ? { ...m, warning: payload.warning } : m
                )
              );
            }
          } else if (eventName === 'error') {
            throw new Error(payload.error || 'Stream error');
          }
        }
      }
    } catch (err) {
      setMessages((prev) => {
        const errorText = err.message || 'Could not reach the server. Make sure the backend is running.';
        if (botMessageAdded) {
          return prev.map((m) =>
            m.id === botMsgId ? { ...m, text: m.text || errorText } : m
          );
        }
        return [
          ...prev,
          { id: botMsgId, type: 'bot', text: errorText, sources: [] },
        ];
      });
    } finally {
      setIsTyping(false);
    }
  };

  const handleSend = (e) => {
    e.preventDefault();
    sendQuery(inputValue);
  };

  const handleClearChat = () => {
    setMessages([INITIAL_MESSAGE]);
  };

  return (
    <div className="app-shell">
      {sidebarOpenMobile && (
        <div
          className="mobile-backdrop"
          onClick={() => setSidebarOpenMobile(false)}
        />
      )}
      <DocumentSidebar
        documents={documents}
        selectedDocIds={selectedDocIds}
        onToggleDoc={handleToggleDoc}
        onPreviewDoc={handlePreviewDoc}
        onUploadFile={handleUploadFile}
        onAddText={handleAddText}
        onDeleteDoc={handleDeleteDoc}
        onClearAll={handleClearAll}
        isUploading={isUploading}
        uploadError={uploadError}
        isOpenMobile={sidebarOpenMobile}
        onCloseMobile={() => setSidebarOpenMobile(false)}
      />
      <ChatWindow
        messages={messages}
        inputValue={inputValue}
        onInputChange={setInputValue}
        onSend={handleSend}
        onQuickPrompt={sendQuery}
        onClearChat={handleClearChat}
        isTyping={isTyping}
        embedderReady={embedderReady}
        activeProviderLabel={getActiveProviderLabel()}
        activeDocCount={selectedDocIds.length}
        onOpenSidebar={() => setSidebarOpenMobile(true)}
        onOpenSettings={() => setSettingsOpen(true)}
      />
      <SettingsModal
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        aiConfig={aiConfig}
        onSave={handleSaveAiConfig}
        apiBase={API_BASE}
      />
      <DocumentPreviewModal
        doc={previewDoc}
        onClose={() => setPreviewDoc(null)}
      />
    </div>
  );
}
