import React from 'react';
import { X, FileText } from 'lucide-react';

export default function DocumentPreviewModal({ doc, onClose }) {
  if (!doc) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-card-wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title">
            <FileText size={18} className="accent-icon" />
            <h3>{doc.title}</h3>
          </div>
          <button type="button" className="icon-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="preview-meta">
          {doc.chunkCount} chunk{doc.chunkCount === 1 ? '' : 's'} · {doc.charCount.toLocaleString()} characters
        </div>

        <div className="preview-chunks">
          {(doc.chunks || []).map((chunk) => (
            <div key={chunk.id} className="preview-chunk">
              <div className="preview-chunk-label">Chunk #{chunk.id}</div>
              <pre>{chunk.text}</pre>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
