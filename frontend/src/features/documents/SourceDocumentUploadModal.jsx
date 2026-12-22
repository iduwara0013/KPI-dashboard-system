import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, CircleDashed, Download, FileSpreadsheet, FileText, LoaderCircle, Paperclip, Trash2, Upload } from 'lucide-react';
import { request } from '../../services/api.js';
import { Badge, ErrorBox, Field, Modal } from '../../components/ui.jsx';
import { safeHref } from '../../utils/safeHref.js';
import './documents.css';

const ACCEPT = '.pdf,.doc,.docx,.xls,.xlsx,.csv,.jpg,.jpeg,.png,.webp';

function formatBytes(bytes) {
  const num = Number(bytes || 0);
  if (num >= 1024 * 1024) return `${(num / (1024 * 1024)).toFixed(2)} MB`;
  return `${Math.max(1, Math.round(num / 1024))} KB`;
}

export default function SourceDocumentUploadModal({
  workAssignmentId,
  taskId = null,
  activityTitle = '',
  activities = null,
  onClose,
  onUploaded,
}) {
  const [selectedAssignmentId, setSelectedAssignmentId] = useState(
    workAssignmentId ? String(workAssignmentId) : (activities?.[0] ? String(activities[0].work_assignment_id) : ''),
  );
  const [info, setInfo] = useState(null);
  const [loading, setLoading] = useState(Boolean(selectedAssignmentId));
  const [label, setLabel] = useState('');
  const [note, setNote] = useState('');
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [error, setError] = useState(null);
  const requestSeq = useRef(0);
  const fileInputRef = useRef(null);

  const selectedActivityObj = activities?.find(item => String(item.work_assignment_id) === String(selectedAssignmentId)) || null;
  const effectiveTaskId = taskId ?? selectedActivityObj?.task_id ?? null;

  async function loadAssignmentDocs(id) {
    const seq = ++requestSeq.current;
    if (!id) {
      setInfo(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await request(`/evaluation-documents/assignments/${id}`);
      if (seq !== requestSeq.current) return;
      setInfo(res);
      setLabel(prev => prev || res.source_document_options?.[0] || '');
    } catch (err) {
      if (seq === requestSeq.current) setError(err);
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }

  useEffect(() => {
    setLabel('');
    setConfirmDeleteId(null);
    loadAssignmentDocs(selectedAssignmentId);
  }, [selectedAssignmentId]);

  async function submit(event) {
    event.preventDefault();
    if (busy || !selectedAssignmentId || files.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append('work_assignment_id', String(selectedAssignmentId));
      if (effectiveTaskId) form.append('task_id', String(effectiveTaskId));
      if (label.trim()) form.append('document_label', label.trim());
      if (note.trim()) form.append('note', note.trim());
      files.forEach(file => form.append('files[]', file));

      const res = await request('/evaluation-documents/upload', { method: 'POST', body: form });
      setFiles([]);
      setNote('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      await loadAssignmentDocs(selectedAssignmentId);
      if (onUploaded) await onUploaded(res.message);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  async function removeDocument(docId) {
    setDeletingId(docId);
    setConfirmDeleteId(null);
    setError(null);
    try {
      const res = await request(`/evaluation-documents/${docId}`, { method: 'DELETE' });
      await loadAssignmentDocs(selectedAssignmentId);
      if (onUploaded) await onUploaded(res.message);
    } catch (err) {
      setError(err);
    } finally {
      setDeletingId(null);
    }
  }

  const options = info?.source_document_options || [];
  const checklist = info?.checklist || [];
  const checklistSummary = info?.checklist_summary || null;
  const existingDocs = info?.documents || [];
  const subtitle = info?.activity
    ? `${info.activity.balance_scorecard} · ${info.activity.kpa_code} · ${info.activity.activity_title}`
    : (activityTitle || 'Attach evaluation documents from your PC');

  return <Modal
    title="Source Documents for Evaluation"
    subtitle={subtitle}
    icon={FileText}
    className="delivery-modal"
    onClose={onClose}
  >
    <form onSubmit={submit}>
      <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <ErrorBox error={error} />

        {Array.isArray(activities) && activities.length > 0 && (
          <Field label="Select KPA / Activity" required>
            <select
              value={selectedAssignmentId}
              onChange={e => setSelectedAssignmentId(e.target.value)}
              required
            >
              {activities.map(item => (
                <option key={item.work_assignment_id} value={item.work_assignment_id}>
                  [{item.balance_scorecard} · {item.kpa_code}] {item.activity_title}
                </option>
              ))}
            </select>
          </Field>
        )}

        {loading ? (
          <div className="content-loading"><LoaderCircle className="spin" /><p>Loading source documents…</p></div>
        ) : (
          <>
            {checklist.length > 0 && (
              <div className="eval-checklist-card">
                <div className="eval-checklist-head">
                  <strong>Required Source Document Checklist</strong>
                  <span className={`eval-checklist-badge ${checklistSummary?.completed === checklistSummary?.total ? 'is-done' : ''}`}>
                    {checklistSummary?.completed ?? 0} / {checklistSummary?.total ?? checklist.length} uploaded ({checklistSummary?.pct ?? 0}%)
                  </span>
                </div>
                <div className="eval-checklist-bar">
                  <span style={{ width: `${checklistSummary?.pct ?? 0}%` }} />
                </div>
                <ul className="eval-checklist-items">
                  {checklist.map(item => (
                    <li className={`eval-checklist-row ${item.uploaded ? 'is-uploaded' : 'is-missing'}`} key={`${item.index}-${item.label}`}>
                      <span className="eval-checklist-status-icon">
                        {item.uploaded ? <CheckCircle2 size={16} /> : <CircleDashed size={16} />}
                      </span>
                      <div className="eval-checklist-meta">
                        <strong>{item.index}. {item.label}</strong>
                        <small>{item.uploaded ? `${item.count} file${item.count === 1 ? '' : 's'} uploaded` : 'Pending upload'}</small>
                      </div>
                      <div className="eval-checklist-actions">
                        {item.uploaded && item.files?.[0]?.download_url && safeHref(item.files[0].download_url, { allowRelative: true }) && (
                          <a
                            className="btn btn-secondary btn-small"
                            href={`${safeHref(item.files[0].download_url, { allowRelative: true })}?download=1`}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            <Download size={12} /> View
                          </a>
                        )}
                        {info?.can_upload && (
                          <button
                            type="button"
                            className={`btn btn-small ${label === item.label ? 'btn-primary' : 'btn-secondary'}`}
                            onClick={() => {
                              setLabel(item.label);
                              fileInputRef.current?.focus();
                            }}
                          >
                            <Upload size={12} /> {item.uploaded ? 'Add more' : 'Upload'}
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {info?.can_upload && (
              <div className="delivery-evidence-link">
                <span className="delivery-link-heading"><Upload size={16} />Upload from PC</span>

                {options.length > 0 && (
                  <div style={{ marginBottom: 8 }}>
                    <small style={{ color: 'var(--muted)', fontWeight: 600 }}>Required evaluation source documents (click to select):</small>
                    <div className="eval-docs-option-pills">
                      {options.map(opt => (
                        <button
                          key={opt}
                          type="button"
                          className={`eval-docs-option-pill ${label === opt ? 'is-active' : ''}`}
                          onClick={() => setLabel(opt)}
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <Field label="Source document name / label" required hint="Select a required source document above or type a clear document name.">
                  <input
                    type="text"
                    required
                    maxLength={255}
                    value={label}
                    onChange={e => setLabel(e.target.value)}
                    placeholder="e.g. Financial Statements, Master Procurement Plan (MPP)"
                  />
                </Field>

                <Field
                  label="Select files from your PC"
                  required
                  hint="PDF, Word (DOC/DOCX), Excel (XLS/XLSX/CSV), or Images (JPG/PNG/WEBP) · max 15 MB each · up to 5 files."
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept={ACCEPT}
                    required={files.length === 0}
                    onChange={e => setFiles(Array.from(e.target.files || []).slice(0, 5))}
                  />
                </Field>

                {files.length > 0 && (
                  <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: 12.5 }}>
                    {files.map((file, idx) => (
                      <li key={`${file.name}-${idx}`}>{file.name} ({formatBytes(file.size)})</li>
                    ))}
                  </ul>
                )}

                <Field label="Remarks / period note (optional)">
                  <input
                    type="text"
                    maxLength={1000}
                    value={note}
                    onChange={e => setNote(e.target.value)}
                    placeholder={`e.g. Q1 ${new Date().getFullYear()} verified report`}
                  />
                </Field>
              </div>
            )}

            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                <strong style={{ fontSize: '0.88rem', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Paperclip size={15} /> Uploaded documents for this activity ({existingDocs.length})
                </strong>
              </div>
              {existingDocs.length === 0 ? (
                <p style={{ fontSize: '0.83rem', color: 'var(--muted)', margin: 0 }}>
                  No evaluation documents or task proof files have been uploaded for this activity yet.
                </p>
              ) : (
                <div className="eval-docs-existing-list">
                  {existingDocs.map(doc => (
                    <div className="eval-docs-file-row" key={`${doc.source_kind}-${doc.id}`}>
                      <div className="eval-docs-file-info">
                        <span className={`eval-docs-file-icon ${doc.source_kind === 'submission_proof' ? 'is-proof' : ''}`}>
                          {doc.original_name?.match(/\.(xlsx?|csv)$/i) ? <FileSpreadsheet size={16} /> : <FileText size={16} />}
                        </span>
                        <div className="eval-docs-file-meta">
                          <strong>{doc.original_name}</strong>
                          <span>
                            {doc.document_label} · {formatBytes(doc.size_bytes)} · {doc.owner_name}{doc.owner_epf ? ` (${doc.owner_epf})` : ''}
                          </span>
                          {doc.note && <span>{doc.note}</span>}
                        </div>
                      </div>
                      <div className="eval-docs-file-actions">
                        <Badge tone={doc.source_kind === 'submission_proof' ? 'mint' : 'neutral'}>
                          {doc.source_kind === 'submission_proof' ? 'Task proof' : 'Source doc'}
                        </Badge>
                        {safeHref(doc.download_url, { allowRelative: true }) && (
                          <a
                            className="btn btn-secondary btn-small"
                            href={doc.source_kind === 'source_document' ? `${safeHref(doc.download_url, { allowRelative: true })}?download=1` : safeHref(doc.download_url, { allowRelative: true })}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            <Download size={14} /> Download
                          </a>
                        )}
                        {doc.can_delete && (
                          confirmDeleteId === doc.id ? (
                            <>
                              <button
                                type="button"
                                className="btn btn-primary btn-small"
                                disabled={deletingId === doc.id}
                                onClick={() => removeDocument(doc.id)}
                              >
                                {deletingId === doc.id ? 'Removing…' : 'Confirm delete'}
                              </button>
                              <button type="button" className="btn btn-secondary btn-small" onClick={() => setConfirmDeleteId(null)}>
                                Cancel
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              className="icon-button"
                              aria-label={`Remove ${doc.original_name}`}
                              disabled={deletingId === doc.id}
                              onClick={() => setConfirmDeleteId(doc.id)}
                            >
                              {deletingId === doc.id ? <LoaderCircle size={14} className="spin" /> : <Trash2 size={14} />}
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>

      <div className="modal-footer">
        <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>Close</button>
        {info?.can_upload && (
          <button type="submit" className="btn btn-primary" disabled={busy || files.length === 0}>
            {busy ? <LoaderCircle size={16} className="spin" /> : <Upload size={16} />}
            Upload source document{files.length > 1 ? `s (${files.length})` : ''}
          </button>
        )}
      </div>
    </form>
  </Modal>;
}
