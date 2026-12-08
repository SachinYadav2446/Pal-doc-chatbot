import React, { useRef, useState } from 'react';
import {
  FileText,
  Upload,
  Plus,
  Trash2,
  CheckSquare,
  Square,
  Loader2,
  X,
  Eye,
} from 'lucide-react';

const ACCEPTED_EXTENSIONS = '.txt,.md,.markdown,.json,.csv,.log,.pdf';

export default function DocumentSidebar({
  documents,
  selectedDocIds,
  onToggleDoc,
  onPreviewDoc,
  onUploadFile,
  onAddText,
  onDeleteDoc,
  onClearAll,
  isUploading,
  uploadError,
  isOpenMobile,
  onCloseMobile,
}) {
  const fileInputRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);
  const [showPasteForm, setShowPasteForm] = useState(false);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      onUploadFile(file);
      e.target.value = '';
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      onUploadFile(file);
    }
  };

  const handlePasteSubmit = async (e) => {
    e.preventDefault();
    if (!noteContent.trim()) return;
    const ok = await onAddText({
      title: noteTitle.trim() || 'Pasted Note',
      content: noteContent,
    });
    if (ok) {
      setNoteTitle('');
      setNoteContent('');
      setShowPasteForm(false);
    }
  };

  return (
    <aside className={`doc-sidebar ${isOpenMobile ? 'open' : ''}`}>
      <div className="sidebar-header">
        <div className="sidebar-title-row">
          <FileText size={18} className="accent-icon" />
          <h2>Knowledge Base</h2>
        </div>
        <button
          type="button"
          className="icon-btn mobile-only"
          onClick={onCloseMobile}
          aria-label="Close sidebar"
        >
          <X size={18} />
        </button>
      </div>

      <div
        className={`upload-dropzone ${isDragging ? 'dragging' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        onClick={() => !isUploading && fileInputRef.current?.click()}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept={ACCEPTED_EXTENSIONS}
          onChange={handleFileChange}
          hidden
        />
        {isUploading ? (
          <div className="dropzone-content">
            <Loader2 size={22} className="spin accent-icon" />
            <span>Indexing document...</span>
          </div>
        ) : (
          <div className="dropzone-content">
            <Upload size={22} className="accent-icon" />
            <span>Drop file or click to upload</span>
            <small>.pdf, .txt, .md, .json, .csv</small>
          </div>
        )}
      </div>

      <button
        type="button"
        className="paste-toggle-btn"
        onClick={() => setShowPasteForm((prev) => !prev)}
      >
        <Plus size={16} />
        <span>{showPasteForm ? 'Cancel Paste' : 'Paste Text / Notes'}</span>
      </button>

      {showPasteForm && (
        <form className="paste-form" onSubmit={handlePasteSubmit}>
          <input
            type="text"
            placeholder="Document title (optional)"
            value={noteTitle}
            onChange={(e) => setNoteTitle(e.target.value)}
            disabled={isUploading}
          />
          <textarea
            rows={5}
            placeholder="Paste your article, notes, code docs, or FAQ here..."
            value={noteContent}
            onChange={(e) => setNoteContent(e.target.value)}
            disabled={isUploading}
            required
          />
          <button type="submit" disabled={isUploading || !noteContent.trim()}>
            {isUploading ? 'Indexing...' : 'Add to Knowledge Base'}
          </button>
        </form>
      )}

      {uploadError && <div className="sidebar-error">{uploadError}</div>}

      <div className="doc-list-header">
        <span>Documents ({documents.length})</span>
        {documents.length > 0 && (
          <button type="button" className="text-danger-btn" onClick={onClearAll}>
            Clear all
          </button>
        )}
      </div>

      <div className="doc-list">
        {documents.length === 0 ? (
          <div className="doc-empty">
            No documents added yet. Upload a file or paste text above so Pal can answer from it.
          </div>
        ) : (
          documents.map((doc) => {
            const isSelected = selectedDocIds.includes(doc.id);
            return (
              <div
                key={doc.id}
                className={`doc-card ${isSelected ? 'selected' : ''}`}
              >
                <button
                  type="button"
                  className="doc-check-btn"
                  onClick={() => onToggleDoc(doc.id)}
                  title={isSelected ? 'Exclude from search' : 'Include in search'}
                >
                  {isSelected ? (
                    <CheckSquare size={16} className="accent-icon" />
                  ) : (
                    <Square size={16} />
                  )}
                </button>
                <div className="doc-info" onClick={() => onToggleDoc(doc.id)}>
                  <div className="doc-title" title={doc.title}>
                    {doc.title}
                  </div>
                  <div className="doc-meta">
                    {doc.chunkCount} chunk{doc.chunkCount === 1 ? '' : 's'} ·{' '}
                    {doc.charCount.toLocaleString()} chars
                  </div>
                </div>
                <button
                  type="button"
                  className="doc-action-btn"
                  onClick={() => onPreviewDoc(doc.id)}
                  title="Preview extracted text"
                >
                  <Eye size={15} />
                </button>
                <button
                  type="button"
                  className="doc-delete-btn"
                  onClick={() => onDeleteDoc(doc.id)}
                  title="Delete document"
                >
                  <Trash2 size={15} />
                </button>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
