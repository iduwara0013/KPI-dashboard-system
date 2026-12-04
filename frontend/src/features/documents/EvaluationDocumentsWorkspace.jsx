import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDays,
  CheckCircle2,
  Download,
  FileArchive,
  FileSpreadsheet,
  FileText,
  FolderCheck,
  FolderDown,
  FolderOpen,
  LoaderCircle,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { request, requestBlob } from '../../services/api.js';
import { Avatar, Badge, Empty, ErrorBox } from '../../components/ui.jsx';
import { safeHref } from '../../utils/safeHref.js';
import { bscStyle } from '../scorecard/scorecardFormat.js';
import SourceDocumentUploadModal from './SourceDocumentUploadModal.jsx';
import './documents.css';

function formatBytes(bytes) {
  const num = Number(bytes || 0);
  if (num >= 1024 * 1024) return `${(num / (1024 * 1024)).toFixed(2)} MB`;
  return `${Math.max(1, Math.round(num / 1024))} KB`;
}

function formatDate(iso) {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return String(iso).slice(0, 10);
  return parsed.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export default function EvaluationDocumentsWorkspace({ session }) {
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [departmentId, setDepartmentId] = useState('');
  const [query, setQuery] = useState('');
  const [folderFilter, setFolderFilter] = useState('all');
  const [data, setData] = useState(null);
  const [selectedPersonId, setSelectedPersonId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [zipBusy, setZipBusy] = useState('');
  const [deletingId, setDeletingId] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [toast, setToast] = useState('');
  const requestSeq = useRef(0);

  async function load(targetYear = year, targetDept = departmentId) {
    const seq = ++requestSeq.current;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (targetYear) params.set('year', targetYear);
      if (targetDept) params.set('department_id', targetDept);
      const res = await request(`/evaluation-documents/workspace?${params.toString()}`);
      if (seq !== requestSeq.current) return;
      setData(res);
      if (res.year && String(res.year) !== String(targetYear)) {
        setYear(String(res.year));
      }
      setSelectedPersonId(prev => {
        if (prev && res.people.some(p => String(p.id) === String(prev))) return prev;
        const withDocs = res.people.find(p => p.document_count > 0);
        return withDocs ? withDocs.id : (res.people[0]?.id ?? null);
      });
    } catch (err) {
      if (seq === requestSeq.current) setError(err);
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }

  useEffect(() => {
    load(year, departmentId);
  }, [year, departmentId]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), 5000);
    return () => clearTimeout(timer);
  }, [toast]);

  async function downloadZip(url, fallbackName, busyKey) {
    setZipBusy(busyKey);
    setError(null);
    try {
      const { blob, disposition } = await requestBlob(url, {
        headers: {
          Accept: 'application/zip, application/json',
          ...(session?.id ? { 'X-Workspace-User': String(session.id) } : {}),
        },
      });
      const match = disposition.match(/filename="?([^"]+)"?/i);
      const filename = match?.[1] || fallbackName;
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 2000);
      setToast(`Downloaded structured folder archive: ${filename}`);
    } catch (err) {
      setError(err);
    } finally {
      setZipBusy('');
    }
  }

  async function removeDocument(docId) {
    setDeletingId(docId);
    setConfirmDeleteId(null);
    setError(null);
    try {
      const res = await request(`/evaluation-documents/${docId}`, { method: 'DELETE' });
      setToast(res.message || 'Source document removed.');
      await load(year, departmentId);
    } catch (err) {
      setError(err);
    } finally {
      setDeletingId(null);
    }
  }

  const normalizedQuery = query.trim().toLowerCase();

  const filteredPeople = useMemo(() => {
    const list = (data?.people || []).filter(p => folderFilter === 'all' || p.document_count > 0);
    if (!normalizedQuery) return list;
    const docs = data?.documents || [];
    const matchingOwnerIds = new Set(
      docs
        .filter(d => [d.original_name, d.document_label, d.balance_scorecard, d.kpa_code, d.kpa_title, d.kpi_title, d.activity_title]
          .some(v => String(v || '').toLowerCase().includes(normalizedQuery)))
        .map(d => String(d.owner_user_id)),
    );
    return list.filter(p => [p.name, p.employee_number, p.designation, p.department_name]
      .some(v => String(v || '').toLowerCase().includes(normalizedQuery)) || matchingOwnerIds.has(String(p.id)));
  }, [data, normalizedQuery, folderFilter]);

  const selectedPerson = useMemo(
    () => (data?.people || []).find(p => String(p.id) === String(selectedPersonId)) || filteredPeople[0] || null,
    [data, selectedPersonId, filteredPeople],
  );

  const selectedDocs = useMemo(() => {
    if (!selectedPerson) return [];
    const docs = (data?.documents || []).filter(d => String(d.owner_user_id) === String(selectedPerson.id));
    if (!normalizedQuery) return docs;
    const personMatches = [selectedPerson.name, selectedPerson.employee_number, selectedPerson.designation, selectedPerson.department_name]
      .some(v => String(v || '').toLowerCase().includes(normalizedQuery));
    if (personMatches) return docs;
    return docs.filter(d => [d.original_name, d.document_label, d.balance_scorecard, d.kpa_code, d.kpa_title, d.kpi_title, d.activity_title, d.note]
      .some(v => String(v || '').toLowerCase().includes(normalizedQuery)));
  }, [data, selectedPerson, normalizedQuery]);

  const groupedByBsc = useMemo(() => {
    const bscMap = new Map();
    for (const doc of selectedDocs) {
      const bsc = doc.balance_scorecard || 'General';
      if (!bscMap.has(bsc)) bscMap.set(bsc, new Map());
      const kpaMap = bscMap.get(bsc);
      const kpaKey = `${doc.kpa_code || 'KPA'}::${doc.kpa_title || ''}`;
      if (!kpaMap.has(kpaKey)) {
        kpaMap.set(kpaKey, { kpa_code: doc.kpa_code, kpa_title: doc.kpa_title, files: [] });
      }
      kpaMap.get(kpaKey).files.push(doc);
    }
    return [...bscMap.entries()].map(([bsc, kpaMap]) => ({
      bsc,
      kpas: [...kpaMap.values()].sort((a, b) => String(a.kpa_code).localeCompare(String(b.kpa_code))),
    }));
  }, [selectedDocs]);

  const totalPeople = data?.people?.length || 0;
  const peopleWithDocs = (data?.people || []).filter(p => p.document_count > 0).length;
  const totalDocs = data?.documents?.length || 0;
  const hasTeam = totalPeople > 1;
  const years = data?.years?.length ? data.years : [Number(year)];

  return <section className="eval-docs-shell">
    <section className="edocs-hero" aria-label="Evaluation source documents overview">
      <div className="edocs-hero-top">
        <div className="edocs-hero-copy">
          <div className="edocs-eyebrow-row">
            <span className="bento-hero-eyebrow"><span className="bento-hero-dot" />CPSTL · Evaluation Document Vault</span>
            <span className="edocs-chip"><CalendarDays size={12} />{year}</span>
          </div>
          <h1>Evaluation Source Documents</h1>
          <p className="edocs-hero-sub">
            Upload Source Documents for Evaluation and download structured archives (<code>EPF_Name / Balance_Scorecard / KPA / file</code>) across your reporting hierarchy.
          </p>
        </div>

        <div className="edocs-hero-actions">
          <select className="edocs-hero-select" aria-label="Performance year" value={year} onChange={e => setYear(e.target.value)}>
            {years.map(y => <option key={y} value={y}>{y}</option>)}
          </select>
          {(data?.departments?.length || 0) > 1 && (
            <select className="edocs-hero-select" aria-label="Filter by department" value={departmentId} onChange={e => setDepartmentId(e.target.value)}>
              <option value="">All authorized departments</option>
              {data.departments.map(dept => <option key={dept.id} value={dept.id}>{dept.name}</option>)}
            </select>
          )}
          <button type="button" className="edocs-hero-btn" disabled={loading} onClick={() => load(year, departmentId)}>
            <RefreshCw size={14} /> Refresh
          </button>
          {hasTeam && (
            <button
              type="button"
              className="edocs-hero-btn"
              disabled={totalDocs === 0 || zipBusy !== ''}
              onClick={() => downloadZip(
                `/api/evaluation-documents/export/team/${year}${departmentId ? `?department_id=${departmentId}` : ''}`,
                `Team_${year}_Evaluation_Documents.zip`,
                'team',
              )}
            >
              {zipBusy === 'team' ? <LoaderCircle size={14} className="spin" /> : <FileArchive size={14} />}
              Download all (.zip)
            </button>
          )}
          {data?.can_upload && (data.my_activities?.length || 0) > 0 && (
            <button type="button" className="edocs-hero-btn is-primary" onClick={() => setUploadOpen(true)}>
              <Upload size={14} /> Upload source document
            </button>
          )}
        </div>
      </div>

      <div className="edocs-metrics">
        <div className="edocs-metric">
          <div className="edocs-metric-head"><span>People &amp; folders</span><Users size={14} /></div>
          <div className="edocs-metric-val"><strong>{totalPeople}</strong><small>in scope</small></div>
        </div>
        <div className="edocs-metric">
          <div className="edocs-metric-head"><span>Total files</span><FileText size={14} /></div>
          <div className="edocs-metric-val"><strong>{totalDocs}</strong><small>{year} archive</small></div>
        </div>
        <div className="edocs-metric">
          <div className="edocs-metric-head"><span>Folders with files</span><FolderCheck size={14} /></div>
          <div className="edocs-metric-val"><strong>{peopleWithDocs}</strong><small>of {totalPeople} staff</small></div>
        </div>
        <div className="edocs-metric">
          <div className="edocs-metric-head"><span>Selected folder</span><FolderOpen size={14} /></div>
          <div className="edocs-metric-val">
            <strong className="is-name" title={selectedPerson?.name}>{selectedPerson?.name || 'None'}</strong>
            <small>{selectedPerson ? `${selectedPerson.document_count} file${selectedPerson.document_count === 1 ? '' : 's'}` : '—'}</small>
          </div>
        </div>
      </div>
    </section>

    <ErrorBox error={error} />

    {loading && !data ? (
      <div className="content-loading"><LoaderCircle className="spin" /><p>Loading evaluation documents…</p></div>
    ) : data && (
      <div className="eval-docs-grid">
        <aside className="eval-docs-people" aria-label="People in your reporting hierarchy">
          <div className="eval-docs-people-header">
            <div className="eval-docs-people-top">
              <h2><Users size={15} /> People &amp; folders <Badge>{filteredPeople.length}</Badge></h2>
              <div className="edocs-mini-tabs" role="tablist" aria-label="Filter folders">
                <button type="button" role="tab" aria-selected={folderFilter === 'all'} className={`edocs-mini-tab ${folderFilter === 'all' ? 'is-active' : ''}`} onClick={() => setFolderFilter('all')}>All</button>
                <button type="button" role="tab" aria-selected={folderFilter === 'with_files'} className={`edocs-mini-tab ${folderFilter === 'with_files' ? 'is-active' : ''}`} onClick={() => setFolderFilter('with_files')}>With files ({peopleWithDocs})</button>
              </div>
            </div>
            <label className="edocs-sidebar-search">
              <Search size={14} />
              <input
                aria-label="Search people, KPAs or documents"
                placeholder="Search EPF, name, KPA or file…"
                value={query}
                onChange={e => setQuery(e.target.value)}
              />
              {query && (
                <button type="button" className="icon-button" aria-label="Clear search" onClick={() => setQuery('')} style={{ padding: 2 }}>
                  <X size={13} />
                </button>
              )}
            </label>
          </div>
          {filteredPeople.length === 0 ? (
            <div style={{ padding: 16 }}>
              <Empty
                icon={Users}
                title="No matching folders"
                text="Adjust your search or switch back to All folders."
                action={(query || folderFilter !== 'all') ? (
                  <button type="button" className="btn btn-secondary btn-small" onClick={() => { setQuery(''); setFolderFilter('all'); }}>
                    Show all folders
                  </button>
                ) : null}
              />
            </div>
          ) : (
            <div className="eval-docs-people-list">
              {filteredPeople.map((person, idx) => {
                const isSelected = selectedPerson && String(selectedPerson.id) === String(person.id);
                const busyKey = `person:${person.id}`;
                return (
                  <div className={`eval-docs-person-row ${isSelected ? 'is-selected' : ''}`} key={person.id}>
                    <button
                      type="button"
                      className="eval-docs-person-btn"
                      onClick={() => setSelectedPersonId(person.id)}
                    >
                      <Avatar name={person.name} src={person.avatar_url} index={idx} small />
                      <div className="eval-docs-person-copy">
                        <strong>{person.name}</strong>
                        <small>EPF {person.employee_number || '—'} · {person.designation || person.department_name}</small>
                        <div className="eval-docs-person-tags">
                          <span className={`eval-docs-rel-pill ${person.relationship === 'self' ? 'is-self' : ''}`}>
                            {person.relationship === 'self' ? 'My folder' : person.relationship === 'direct_report' ? 'Direct report' : 'Team member'}
                          </span>
                          <span className={`eval-docs-count-pill ${person.document_count > 0 ? 'has-docs' : ''}`}>
                            {person.document_count} file{person.document_count === 1 ? '' : 's'}
                          </span>
                        </div>
                      </div>
                    </button>
                    <button
                      type="button"
                      className="eval-docs-zip-mini"
                      title={`Download ${person.folder_name}.zip`}
                      aria-label={`Download folder for ${person.name}`}
                      disabled={person.document_count === 0 || zipBusy !== ''}
                      onClick={() => downloadZip(
                        `/api/evaluation-documents/export/person/${person.id}/${year}`,
                        `${person.folder_name}_${year}_Evaluation_Documents.zip`,
                        busyKey,
                      )}
                    >
                      {zipBusy === busyKey ? <LoaderCircle size={14} className="spin" /> : <FolderDown size={15} />}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </aside>

        <div className="eval-docs-detail">
          {!selectedPerson ? (
            <section className="panel">
              <Empty icon={FolderOpen} title="Select a person" text="Choose a person on the left to inspect and download their Evaluation Source Documents." />
            </section>
          ) : (
            <>
              <header className="eval-docs-person-card">
                <div className="edocs-selected-id">
                  <Avatar name={selectedPerson.name} src={selectedPerson.avatar_url} />
                  <div>
                    <h2>{selectedPerson.name}</h2>
                    <p>
                      EPF {selectedPerson.employee_number || '—'} · {selectedPerson.designation || 'Staff Member'} · {selectedPerson.department_name}
                    </p>
                    <div className="eval-docs-folder-preview">
                      <FolderOpen size={13} />
                      <span>{selectedPerson.folder_name} / Balance_Scorecard / KPA / file</span>
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {selectedPerson.relationship === 'self' && data.can_upload && (data.my_activities?.length || 0) > 0 && (
                    <button type="button" className="btn btn-secondary" onClick={() => setUploadOpen(true)}>
                      <Upload size={15} /> Upload document
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={selectedPerson.document_count === 0 || zipBusy !== ''}
                    onClick={() => downloadZip(
                      `/api/evaluation-documents/export/person/${selectedPerson.id}/${year}`,
                      `${selectedPerson.folder_name}_${year}_Evaluation_Documents.zip`,
                      `person:${selectedPerson.id}`,
                    )}
                  >
                    {zipBusy === `person:${selectedPerson.id}` ? <LoaderCircle size={16} className="spin" /> : <FolderDown size={16} />}
                    Download folder (.zip) · {selectedPerson.document_count}
                  </button>
                </div>
              </header>

              {groupedByBsc.length === 0 ? (
                <section className="panel" style={{ borderRadius: 16 }}>
                  <Empty
                    icon={FileText}
                    title={`No evaluation documents for ${selectedPerson.name} (${year})`}
                    text="Source documents uploaded on activities (Operational or Delivery) and proof files attached to task submissions will appear here automatically, grouped by Balance Scorecard and KPA."
                    action={selectedPerson.relationship === 'self' && data.can_upload && (data.my_activities?.length || 0) > 0 ? (
                      <button type="button" className="btn btn-primary" onClick={() => setUploadOpen(true)}>
                        <Upload size={15} /> Upload first source document
                      </button>
                    ) : null}
                  />
                </section>
              ) : (
                groupedByBsc.map(group => {
                  const style = bscStyle(group.bsc);
                  return (
                    <section className="eval-docs-bsc-group" key={group.bsc}>
                      <div className="eval-docs-bsc-head" style={{ background: style.bg, color: style.color }}>
                        <span>{group.bsc}</span>
                        <span>{group.kpas.reduce((sum, k) => sum + k.files.length, 0)} file(s)</span>
                      </div>
                      {group.kpas.map(kpa => (
                        <div className="eval-docs-kpa-group" key={`${kpa.kpa_code}-${kpa.kpa_title}`}>
                          <div className="eval-docs-kpa-head">
                            <strong>{kpa.kpa_code} · {kpa.kpa_title}</strong>
                            <small>{kpa.files.length} file{kpa.files.length === 1 ? '' : 's'}</small>
                          </div>
                          <div className="eval-docs-file-list">
                            {kpa.files.map(doc => (
                              <div className="eval-docs-file-row" key={doc.uid}>
                                <div className="eval-docs-file-info">
                                  <span className={`eval-docs-file-icon ${doc.source_kind === 'submission_proof' ? 'is-proof' : ''}`}>
                                    {doc.original_name?.match(/\.(xlsx?|csv)$/i) ? <FileSpreadsheet size={16} /> : <FileText size={16} />}
                                  </span>
                                  <div className="eval-docs-file-meta">
                                    <strong>{doc.original_name}</strong>
                                    <span>
                                      {doc.document_label} · {doc.activity_title}
                                    </span>
                                    <span>
                                      {formatBytes(doc.size_bytes)} · Uploaded {formatDate(doc.created_at)} by {doc.uploaded_by_name}
                                      {doc.note ? ` · ${doc.note}` : ''}
                                    </span>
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
                        </div>
                      ))}
                    </section>
                  );
                })
              )}
            </>
          )}
        </div>
      </div>
    )}

    {uploadOpen && data?.my_activities && (
      <SourceDocumentUploadModal
        activities={data.my_activities}
        onClose={() => setUploadOpen(false)}
        onUploaded={async msg => {
          setToast(msg || 'Source document updated.');
          await load(year, departmentId);
        }}
      />
    )}

    {toast && (
      <div className="toast" role="status">
        <CheckCircle2 size={18} />
        <span>{toast}</span>
        <button className="icon-button" aria-label="Dismiss notification" onClick={() => setToast('')}>
          <X size={15} />
        </button>
      </div>
    )}
  </section>;
}
