import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { X, Sparkles, KeyRound, Cpu } from 'lucide-react';

const PROVIDERS = [
  { id: 'auto', label: 'Auto (Env key or Local Extractive)' },
  { id: 'gemini', label: 'Google Gemini (gemini-2.0-flash)' },
  { id: 'groq', label: 'Groq (llama-3.3-70b-versatile)' },
  { id: 'openai', label: 'OpenAI (gpt-4o-mini)' },
  { id: 'ollama', label: 'Ollama (Local LLM)' },
  { id: 'local', label: 'Local Extractive Only (No LLM)' },
];

export default function SettingsModal({ isOpen, onClose, aiConfig, onSave, apiBase }) {
  const [provider, setProvider] = useState(aiConfig.provider || 'auto');
  const [apiKey, setApiKey] = useState(aiConfig.apiKey || '');
  const [ollamaUrl, setOllamaUrl] = useState(aiConfig.ollamaUrl || 'http://127.0.0.1:11434');
  const [ollamaModel, setOllamaModel] = useState(aiConfig.ollamaModel || 'llama3.2');
  const [ollamaModels, setOllamaModels] = useState([]);
  const [ollamaAvailable, setOllamaAvailable] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setProvider(aiConfig.provider || 'auto');
    setApiKey(aiConfig.apiKey || '');
    setOllamaUrl(aiConfig.ollamaUrl || 'http://127.0.0.1:11434');
    setOllamaModel(aiConfig.ollamaModel || 'llama3.2');

    axios
      .get(`${apiBase}/api/ollama/models`, { params: { url: aiConfig.ollamaUrl || 'http://127.0.0.1:11434' } })
      .then(({ data }) => {
        setOllamaAvailable(Boolean(data.available));
        setOllamaModels(data.models || []);
        if (data.models?.length > 0 && !data.models.includes(aiConfig.ollamaModel)) {
          setOllamaModel(data.models[0]);
        }
      })
      .catch(() => {
        setOllamaAvailable(false);
        setOllamaModels([]);
      });
  }, [isOpen, aiConfig, apiBase]);

  if (!isOpen) return null;

  const needsApiKey = provider === 'gemini' || provider === 'groq' || provider === 'openai';

  const handleSubmit = (e) => {
    e.preventDefault();
    onSave({
      provider,
      apiKey: apiKey.trim(),
      ollamaUrl: ollamaUrl.trim() || 'http://127.0.0.1:11434',
      ollamaModel: ollamaModel.trim() || 'llama3.2',
    });
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title">
            <Sparkles size={18} className="accent-icon" />
            <h3>AI Answer Engine</h3>
          </div>
          <button type="button" className="icon-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <form className="modal-form" onSubmit={handleSubmit}>
          <label className="field-label">
            <span>Provider</span>
            <select value={provider} onChange={(e) => setProvider(e.target.value)}>
              {PROVIDERS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>

          {needsApiKey && (
            <label className="field-label">
              <span>
                <KeyRound size={13} /> API Key (stored in your browser only)
              </span>
              <input
                type="password"
                placeholder={`Paste your ${provider.toUpperCase()} API key...`}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
              />
            </label>
          )}

          {provider === 'ollama' && (
            <>
              <label className="field-label">
                <span>
                  <Cpu size={13} /> Ollama URL ({ollamaAvailable ? 'Detected' : 'Not detected'})
                </span>
                <input
                  type="text"
                  value={ollamaUrl}
                  onChange={(e) => setOllamaUrl(e.target.value)}
                />
              </label>

              <label className="field-label">
                <span>Ollama Model</span>
                {ollamaModels.length > 0 ? (
                  <select value={ollamaModel} onChange={(e) => setOllamaModel(e.target.value)}>
                    {ollamaModels.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={ollamaModel}
                    onChange={(e) => setOllamaModel(e.target.value)}
                    placeholder="e.g. llama3.2, qwen2.5, mistral"
                  />
                )}
              </label>
            </>
          )}

          <p className="modal-hint">
            Retrieval always runs locally using <code>Xenova/all-MiniLM-L6-v2</code>. Adding Gemini, Groq, OpenAI, or Ollama upgrades answers from raw excerpts to full natural-language synthesis.
          </p>

          <div className="modal-actions">
            <button type="button" className="btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn-primary">
              Save Settings
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
