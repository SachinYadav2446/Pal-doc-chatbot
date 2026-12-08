import React, { useRef, useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import {
  Bot,
  User,
  Send,
  RotateCcw,
  Menu,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Settings,
  AlertTriangle,
} from 'lucide-react';
import { motion } from 'framer-motion';

const QUICK_PROMPTS = [
  'Summarize this document',
  'What are the key skills and technologies?',
  'List the main highlights',
];

function SourceList({ sources }) {
  const [expanded, setExpanded] = useState(false);
  if (!sources || sources.length === 0) return null;

  return (
    <div className="sources-box">
      <button
        type="button"
        className="sources-toggle"
        onClick={() => setExpanded((prev) => !prev)}
      >
        <BookOpen size={13} />
        <span>
          {sources.length} source{sources.length === 1 ? '' : 's'} matched
        </span>
        {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
      </button>

      {expanded && (
        <div className="sources-list">
          {sources.map((src, idx) => (
            <div key={`${src.documentId}-${src.chunkId}-${idx}`} className="source-item">
              <div className="source-header">
                <span className="source-title">{src.documentTitle}</span>
                <span className="source-score">{src.score}% match</span>
              </div>
              <p className="source-excerpt">{src.excerpt}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function ChatWindow({
  messages,
  inputValue,
  onInputChange,
  onSend,
  onQuickPrompt,
  onClearChat,
  isTyping,
  embedderReady,
  activeProviderLabel,
  activeDocCount,
  onOpenSidebar,
  onOpenSettings,
}) {
  const messagesEndRef = useRef(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isTyping]);

  return (
    <main className="chat-main">
      <header className="chat-header">
        <div className="chat-header-left">
          <button
            type="button"
            className="icon-btn mobile-only"
            onClick={onOpenSidebar}
            aria-label="Open documents sidebar"
          >
            <Menu size={20} />
          </button>
          <div className="pal-brand">
            <Bot size={22} className="accent-icon" />
            <div>
              <h1>Pal</h1>
              <span className="pal-subtitle">
                Document Q&amp;A · {activeDocCount} active doc{activeDocCount === 1 ? '' : 's'}
              </span>
            </div>
          </div>
        </div>

        <div className="chat-header-right">
          <button
            type="button"
            className={`status-pill ${embedderReady ? 'ready' : 'loading'}`}
            onClick={onOpenSettings}
            title="Configure AI Answer Engine"
          >
            <span className="status-dot" />
            <span>{embedderReady ? activeProviderLabel : 'Loading Embedder...'}</span>
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={onOpenSettings}
            title="AI Engine Settings"
          >
            <Settings size={17} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={onClearChat}
            title="Reset conversation"
          >
            <RotateCcw size={17} />
          </button>
        </div>
      </header>

      <div className="chat-messages">
        {messages.map((msg) => (
          <motion.div
            key={msg.id}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18 }}
            className={`chat-row ${msg.type}`}
          >
            <div className="chat-avatar">
              {msg.type === 'bot' ? <Bot size={16} /> : <User size={16} />}
            </div>
            <div className="chat-bubble-wrap">
              <div className="chat-bubble markdown-body">
                {msg.type === 'bot' ? (
                  <ReactMarkdown>{msg.text}</ReactMarkdown>
                ) : (
                  <p>{msg.text}</p>
                )}
              </div>
              {msg.warning && (
                <div className="msg-warning">
                  <AlertTriangle size={12} />
                  <span>{msg.warning}</span>
                </div>
              )}
              {msg.type === 'bot' && <SourceList sources={msg.sources} />}
            </div>
          </motion.div>
        ))}

        {activeDocCount > 0 && messages.length <= 1 && !isTyping && (
          <div className="quick-prompts">
            {QUICK_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                className="quick-prompt-chip"
                onClick={() => onQuickPrompt(prompt)}
              >
                {prompt}
              </button>
            ))}
          </div>
        )}

        {isTyping && (
          <div className="chat-row bot">
            <div className="chat-avatar">
              <Bot size={16} />
            </div>
            <div className="chat-bubble typing-indicator">
              <span />
              <span />
              <span />
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      <form className="chat-input-bar" onSubmit={onSend}>
        <input
          type="text"
          value={inputValue}
          onChange={(e) => onInputChange(e.target.value)}
          placeholder={
            activeDocCount > 0
              ? 'Ask Pal a question about your documents...'
              : 'Upload or paste a document in the sidebar first...'
          }
          disabled={isTyping}
        />
        <button type="submit" disabled={!inputValue.trim() || isTyping}>
          <Send size={17} />
        </button>
      </form>
    </main>
  );
}
