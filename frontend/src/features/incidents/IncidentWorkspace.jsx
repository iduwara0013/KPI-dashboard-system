import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle, ArrowRight, CheckCircle2, Clock3, LoaderCircle, Paperclip,
  Plus, RefreshCw, Search, ShieldAlert, ShieldCheck, SlidersHorizontal, X,
} from 'lucide-react';
import { request } from '../../services/api.js';
import { Badge, Empty, ErrorBox, Field, Modal } from '../../components/ui.jsx';
import { safeHref } from '../../utils/safeHref.js';
import './incidents.css';

const statusMeta = {
  open: ['Open', 'draft'],
  acknowledged: ['Acknowledged', 'blue'],
  resolved: ['Resolved · Pending supervisor review', 'neutral'],
  closed: ['Closed · Reviewed', 'mint'],
  disputed: ['Disputed · No impact', 'neutral'],
};

const severityLabel = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

const formatDate = value => value ? new Date(String(value).replace(' ', 'T') + (String(value).includes('Z') ? '' : 'Z')).toLocaleString('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
}) : '—';

export default function IncidentWorkspace({ session, embedded = true }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [kindFilter, setKindFilter] = useState('all');
  const [slaOnly, setSlaOnly] = useState(false);
  const [deductedOnly, setDeductedOnly] = useState(false);
  const [modal, setModal] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const requestSeq = useRef(0);

  async function load() {
    const seq = ++requestSeq.current;
    setLoading(true);
    setError(null);
    try {
      const res = await request('/incidents/workspace');
      if (seq === requestSeq.current) setData(res);
    } catch (err) {
      if (seq === requestSeq.current) setError(err);
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }

  useEffect(() => { load(); }, []);

  async function afterSave(message) {
    setModal(null);
    setNotice(message);
    await load();
  }

  async function acknowledge(incident) {
    setBusyId(incident.id);
    setError(null);
    try {
      const res = await request(`/incidents/${incident.id}/acknowledge`, { method: 'POST', body: {} });
      setNotice(res.message || 'Incident acknowledged.');
      await load();
    } catch (err) {
      setError(err);
    } finally {
      setBusyId(null);
    }
  }

  const incidents = data?.incidents || [];
  const filtered = incidents.filter(item => {
    const matchesStatus = statusFilter === 'all'
      || (statusFilter === 'active' ? ['open', 'acknowledged'].includes(item.status) : item.status === statusFilter);
    const matchesKind = kindFilter === 'all' || item.kind === kindFilter;
    const matchesSla = !slaOnly || Boolean(item.sla_breached);
    const matchesDeducted = !deductedOnly || (item.status === 'closed' && Number(item.deduction_pct) > 0);
    const q = query.trim().toLowerCase();
    const matchesQuery = !q || [
      item.title, item.description, item.affected_department_name, item.responsible_department_name,
      item.activity_title, item.reported_by_name, item.responsible_user_name,
    ].some(v => String(v || '').toLowerCase().includes(q));
    return matchesStatus && matchesKind && matchesSla && matchesDeducted && matchesQuery;
  });

  const openCount = incidents.filter(i => ['open', 'acknowledged'].includes(i.status)).length;
  const breachCount = incidents.filter(i => i.sla_breached).length;
  const deductionCount = incidents.filter(i => i.status === 'closed' && Number(i.deduction_pct) > 0).length;
  const incidentOnlyCount = incidents.filter(i => i.kind !== 'deduction').length;
  const directDeductionCount = incidents.filter(i => i.kind === 'deduction').length;
  const hasActiveFilters = Boolean(query.trim()) || statusFilter !== 'all' || kindFilter !== 'all' || slaOnly || deductedOnly;

  function resetFilters() {
    setQuery('');
    setStatusFilter('all');
    setKindFilter('all');
    setSlaOnly(false);
    setDeductedOnly(false);
  }

  return <div className={`incidents-workspace ${embedded ? 'workspace-embedded' : ''}`}>
    <section className="inc-hero">
      <div className="inc-hero-top">
        <div className="inc-hero-copy">
          <div className="inc-eyebrow-row">
            <span className="inc-eyebrow"><span className="inc-eyebrow-dot" />CPSTL · SLA &amp; Service Incidents</span>
            {session?.system_role === 'md' && <span className="inc-readonly-chip">Executive read-only view</span>}
          </div>
          <h1>Service incidents &amp; supervisor deductions</h1>
          <p className="inc-hero-sub">
            Report cross-department service outages (e.g. network or IT issues blocking another team) without penalizing affected staff, and record supervisor performance deductions with audit reasons.
          </p>
        </div>

        <div className="inc-hero-actions">
          <button type="button" className="inc-hero-btn" disabled={loading} onClick={load}>
            <RefreshCw size={14} className={loading ? 'spin' : ''} />Refresh
          </button>
          {data?.can_direct_deduct && (
            <button type="button" className="inc-hero-btn" onClick={() => setModal({ kind: 'direct' })}>
              <SlidersHorizontal size={14} />Direct supervisor deduction
            </button>
          )}
          {data?.can_report && (
            <button type="button" className="inc-hero-btn is-primary" onClick={() => setModal({ kind: 'report' })}>
              <Plus size={15} />Report service issue
            </button>
          )}
        </div>
      </div>

      {data && (
        <div className="inc-metrics" role="region" aria-label="Incident summary">
          <button
            type="button"
            className={`inc-metric ${statusFilter === 'active' ? 'is-active' : ''}`}
            onClick={() => {
              setSlaOnly(false);
              setStatusFilter(prev => prev === 'active' ? 'all' : 'active');
            }}
          >
            <span className="inc-metric-head">
              <span>Open / active</span>
              <span className="inc-metric-icon is-amber"><AlertTriangle size={14} /></span>
            </span>
            <span className="inc-metric-val">
              <strong>{String(openCount).padStart(2, '0')}</strong>
              <small>Awaiting fix or response</small>
            </span>
          </button>

          <button
            type="button"
            className={`inc-metric ${slaOnly ? 'is-active' : ''}`}
            onClick={() => setSlaOnly(prev => !prev)}
          >
            <span className="inc-metric-head">
              <span>SLA breaches</span>
              <span className="inc-metric-icon is-crimson"><Clock3 size={14} /></span>
            </span>
            <span className="inc-metric-val">
              <strong>{String(breachCount).padStart(2, '0')}</strong>
              <small>Exceeded target SLA</small>
            </span>
          </button>

          <button
            type="button"
            className={`inc-metric ${deductedOnly ? 'is-active' : ''}`}
            onClick={() => {
              setSlaOnly(false);
              setDeductedOnly(prev => !prev);
            }}
          >
            <span className="inc-metric-head">
              <span>Recorded deductions</span>
              <span className="inc-metric-icon is-violet"><ShieldAlert size={14} /></span>
            </span>
            <span className="inc-metric-val">
              <strong>{String(deductionCount).padStart(2, '0')}</strong>
              <small>Supervisor score reductions</small>
            </span>
          </button>

          <button
            type="button"
            className={`inc-metric ${!hasActiveFilters ? 'is-active' : ''}`}
            onClick={resetFilters}
          >
            <span className="inc-metric-head">
              <span>Total records</span>
              <span className="inc-metric-icon is-green"><ShieldCheck size={14} /></span>
            </span>
            <span className="inc-metric-val">
              <strong>{String(incidents.length).padStart(2, '0')}</strong>
              <small>Incidents &amp; deductions</small>
            </span>
          </button>
        </div>
      )}
    </section>

    {notice && <div className="incident-notice" role="status"><CheckCircle2 size={17} /><span>{notice}</span></div>}
    <ErrorBox error={error} />

    {loading && !data ? <div className="content-loading"><LoaderCircle className="spin" /><p>Loading service incidents…</p></div> : data && (
      <section className="inc-surface" aria-label="Service incident register">
        <div className="inc-toolbar">
          <div className="inc-toolbar-top">
            <div className="inc-type-pills" role="tablist" aria-label="Filter by record type">
              {[
                ['all', 'All records', incidents.length],
                ['incident', 'Cross-dept incidents', incidentOnlyCount],
                ['deduction', 'Supervisor deductions', directDeductionCount],
              ].map(([value, label, count]) => (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  aria-selected={kindFilter === value}
                  className={`inc-pill-btn ${kindFilter === value ? 'is-active' : ''}`}
                  onClick={() => setKindFilter(value)}
                >
                  <span>{label}</span>
                  <span className="inc-pill-count">{count}</span>
                </button>
              ))}
              {slaOnly && (
                <button
                  type="button"
                  className="inc-pill-btn is-active"
                  onClick={() => setSlaOnly(false)}
                >
                  <span>SLA breached only</span>
                  <X size={12} />
                </button>
              )}
            </div>
            <span className="inc-count-chip">
              Showing {filtered.length} of {incidents.length}
            </span>
          </div>

          <div className="inc-filter-row">
            <label className="inc-search">
              <Search size={15} />
              <input
                aria-label="Search incidents"
                placeholder="Search incident, department, activity or person…"
                value={query}
                onChange={e => setQuery(e.target.value)}
              />
              {query && (
                <button type="button" className="inc-search-clear" aria-label="Clear search" onClick={() => setQuery('')}>
                  <X size={13} />
                </button>
              )}
            </label>

            <select className="inc-select" aria-label="Filter by status" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
              <option value="all">All statuses</option>
              <option value="active">Open / active</option>
              <option value="open">Open</option>
              <option value="acknowledged">Acknowledged</option>
              <option value="resolved">Resolved (pending review)</option>
              <option value="closed">Closed (reviewed)</option>
              <option value="disputed">Disputed</option>
            </select>

            {hasActiveFilters && (
              <button type="button" className="btn btn-secondary btn-small" onClick={resetFilters}>
                Reset filters
              </button>
            )}
          </div>
        </div>

        {!filtered.length ? (
          <div className="inc-empty-wrap">
            <Empty
              icon={ShieldCheck}
              title={incidents.length ? 'No matching incidents' : 'No service incidents recorded'}
              text={incidents.length ? 'Try adjusting your search phrase or status filters.' : 'All operational services are running smoothly with 100% baseline score.'}
            />
            {incidents.length > 0 ? (
              <button type="button" className="btn btn-secondary btn-small" onClick={resetFilters}>
                Clear active filters
              </button>
            ) : data?.can_report ? (
              <button type="button" className="btn btn-primary btn-small" onClick={() => setModal({ kind: 'report' })}>
                <Plus size={14} />Report service issue
              </button>
            ) : null}
          </div>
        ) : (
          <div className="incidents-list">
            {filtered.map(item => {
              const [statusLabel, statusTone] = statusMeta[item.status] || [item.status, 'neutral'];
              return (
                <article
                  key={item.id}
                  className={`incident-card ${item.sla_breached ? 'incident-card--breach' : item.kind === 'deduction' ? 'incident-card--deduction' : ''}`}
                >
                  <div className="incident-card-top">
                    <div>
                      <small className="incident-card-kicker">
                        {item.kind === 'deduction' ? `SUPERVISOR DEDUCTION #${item.id}` : `INCIDENT #${item.id}`} · {item.year}
                      </small>
                      <h3>{item.title}</h3>
                    </div>
                    <div className="incident-badges">
                      <span className={`incident-pill incident-pill--${item.severity}`}>{severityLabel[item.severity] || item.severity}</span>
                      <Badge tone={statusTone}>{statusLabel}</Badge>
                      {item.sla_breached && <span className="incident-pill incident-pill--sla">SLA Breached ({item.downtime_hours}h / {item.sla_hours}h)</span>}
                      {Number(item.deduction_pct) > 0 && <span className="incident-pill incident-pill--deduct">-{item.deduction_pct}% score</span>}
                    </div>
                  </div>

                  <div className="incident-route">
                    <span>Affected team: <strong>{item.affected_department_name}</strong> (protected)</span>
                    <ArrowRight size={14} />
                    <span>Responsible dept: <strong>{item.responsible_department_name}</strong></span>
                    {item.activity_title && <><span>·</span><span>Activity: <strong>{item.activity_title}</strong> ({item.execution_mode === 'operational' ? 'Operational / SLA' : 'Delivery'})</span></>}
                    {item.responsible_user_name && <><span>·</span><span>{item.target_scope === 'individual' ? 'Individual deduction:' : 'Owner:'} <strong>{item.responsible_user_name}</strong>{item.target_weight_pct != null ? ` (${item.target_weight_pct}% share)` : ''}</span></>}
                  </div>

                  <p className="incident-desc">{item.description}</p>

                  <div className="incident-meta">
                    <span>Reported by: <strong>{item.reported_by_name}</strong></span>
                    <span>Started: {formatDate(item.started_at)}</span>
                    {item.resolved_at && <span>Resolved: {formatDate(item.resolved_at)} ({item.downtime_hours}h)</span>}
                    {item.sla_hours && <span>SLA target: {item.sla_hours}h</span>}
                    {item.blocked_task_id && <span>Linked blocked task: #{item.blocked_task_id}</span>}
                  </div>

                  {item.resolution_note && (
                    <div className="incident-box">
                      <strong>Resolution note {item.resolved_by_name ? `(${item.resolved_by_name})` : ''}</strong>
                      {item.resolution_note}
                    </div>
                  )}

                  {item.deduction_reason && (
                    <div className="incident-box incident-box--deduction">
                      <strong>
                        {item.status === 'disputed'
                          ? `Dispute note (${item.decided_by_name || 'Department'})`
                          : `Supervisor decision: -${item.deduction_pct}% (${item.decided_by_name || 'Supervisor'})`}
                      </strong>
                      {item.deduction_reason}
                    </div>
                  )}

                  {Array.isArray(item.attachments) && item.attachments.length > 0 && (
                    <div className="incident-attachments">
                      {item.attachments.map(att => {
                        const href = safeHref(att.url, { allowRelative: true });
                        return href ? (
                          <a key={att.id} className="incident-attachment-link" href={href} target="_blank" rel="noopener noreferrer">
                            <Paperclip size={13} /> {att.original_name} ({Math.max(1, Math.round((att.size_bytes || 0) / 1024))} KB)
                          </a>
                        ) : null;
                      })}
                    </div>
                  )}

                  <div className="incident-actions">
                    {item.can_acknowledge && (
                      <button type="button" className="btn btn-secondary btn-small" disabled={busyId === item.id} onClick={() => acknowledge(item)}>
                        {busyId === item.id ? 'Saving…' : 'Acknowledge'}
                      </button>
                    )}
                    {item.can_resolve && (
                      <button type="button" className="btn btn-primary btn-small" onClick={() => setModal({ kind: 'resolve', incident: item })}>
                        Mark resolved
                      </button>
                    )}
                    {item.can_deduct && (
                      <button type="button" className="btn btn-secondary btn-small" onClick={() => setModal({ kind: 'deduct', incident: item })}>
                        {item.status === 'closed' ? 'Update supervisor deduction' : 'Supervisor review / Deduct %'}
                      </button>
                    )}
                    {item.can_dispute && (
                      <button type="button" className="text-button" onClick={() => setModal({ kind: 'dispute', incident: item })}>
                        Dispute
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    )}

    {modal?.kind === 'report' && data && (
      <Modal className="person-modal" title="Report a service incident" subtitle="Report an issue caused by another department or operational service." onClose={() => setModal(null)}>
        <ReportIncidentForm data={data} onClose={() => setModal(null)} onSaved={afterSave} />
      </Modal>
    )}
    {modal?.kind === 'direct' && data && (
      <Modal className="person-modal" title="Direct supervisor performance deduction" subtitle="Deduct % from a subordinate’s activity with a mandatory audit reason." onClose={() => setModal(null)}>
        <DirectDeductionForm data={data} onClose={() => setModal(null)} onSaved={afterSave} />
      </Modal>
    )}
    {modal?.kind === 'resolve' && (
      <Modal className="person-modal" title="Mark service incident resolved" subtitle={`Incident #${modal.incident.id} · ${modal.incident.title}`} onClose={() => setModal(null)}>
        <ResolveIncidentForm incident={modal.incident} onClose={() => setModal(null)} onSaved={afterSave} />
      </Modal>
    )}
    {modal?.kind === 'deduct' && data && (
      <Modal className="person-modal" title="Supervisor performance review & deduction" subtitle={`Incident #${modal.incident.id} · ${modal.incident.title}`} onClose={() => setModal(null)}>
        <DeductIncidentForm incident={modal.incident} assignments={data.assignments} onClose={() => setModal(null)} onSaved={afterSave} />
      </Modal>
    )}
    {modal?.kind === 'dispute' && (
      <Modal className="person-modal" title="Dispute incident attribution" subtitle={`Incident #${modal.incident.id} · ${modal.incident.title}`} onClose={() => setModal(null)}>
        <DisputeIncidentForm incident={modal.incident} onClose={() => setModal(null)} onSaved={afterSave} />
      </Modal>
    )}
  </div>;
}

function ReportIncidentForm({ data, onClose, onSaved }) {
  const defaultAffected = data.user_department_ids?.[0] ? String(data.user_department_ids[0]) : String(data.departments[0]?.id || '');
  const [affectedDept, setAffectedDept] = useState(defaultAffected);
  const [responsibleDept, setResponsibleDept] = useState('');
  const [assignmentId, setAssignmentId] = useState('');
  const [blockedTaskId, setBlockedTaskId] = useState('');
  const [severity, setSeverity] = useState('high');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [files, setFiles] = useState([]);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const deptAssignments = data.assignments.filter(a => String(a.department_id) === String(responsibleDept));

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      let body;
      if (files.length > 0) {
        body = new FormData();
        body.append('affected_department_id', affectedDept);
        body.append('responsible_department_id', responsibleDept);
        if (assignmentId) body.append('work_assignment_id', assignmentId);
        if (blockedTaskId) body.append('blocked_task_id', blockedTaskId);
        body.append('severity', severity);
        body.append('title', title);
        body.append('description', description);
        files.forEach(file => body.append('attachments[]', file));
      } else {
        body = {
          affected_department_id: Number(affectedDept),
          responsible_department_id: Number(responsibleDept),
          work_assignment_id: assignmentId ? Number(assignmentId) : null,
          blocked_task_id: blockedTaskId ? Number(blockedTaskId) : null,
          severity,
          title,
          description,
        };
      }
      const res = await request('/incidents/report', { method: 'POST', body });
      await onSaved(res.message || 'Service incident reported.');
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return <form onSubmit={submit}>
    <div className="modal-body">
      <ErrorBox error={error} />
      <div className="form-grid">
        <Field label="Affected department (your team)" required>
          <select required value={affectedDept} onChange={e => setAffectedDept(e.target.value)}>
            <option value="">Select affected department</option>
            {data.departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </Field>
        <Field label="Responsible department" required>
          <select required value={responsibleDept} onChange={e => { setResponsibleDept(e.target.value); setAssignmentId(''); }}>
            <option value="">Select responsible department</option>
            {data.departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </Field>
      </div>
      <Field label="Responsible service / activity (optional)" hint="Select the network, IT or operational activity responsible for this service.">
        <select value={assignmentId} disabled={!responsibleDept} onChange={e => setAssignmentId(e.target.value)}>
          <option value="">{responsibleDept ? (deptAssignments.length ? 'Select activity / service (optional)' : 'No assigned activities in this department') : 'Choose responsible department first'}</option>
          {deptAssignments.map(a => (
            <option key={a.id} value={a.id}>
              {a.execution_mode === 'operational' ? '[Operational/SLA] ' : ''}{a.activity} — {a.assignee_name} ({a.year})
            </option>
          ))}
        </select>
      </Field>
      <div className="form-grid">
        <Field label="Severity" required>
          <select required value={severity} onChange={e => setSeverity(e.target.value)}>
            <option value="critical">Critical — Operations halted</option>
            <option value="high">High — Major business impact</option>
            <option value="medium">Medium — Degraded service</option>
            <option value="low">Low — Minor issue</option>
          </select>
        </Field>
        {data.my_tasks?.length > 0 && (
          <Field label="My blocked task (optional)" hint="Links this incident to your task so your team is protected.">
            <select value={blockedTaskId} onChange={e => setBlockedTaskId(e.target.value)}>
              <option value="">None</option>
              {data.my_tasks.map(t => <option key={t.id} value={t.id}>#{t.id} · {t.title}</option>)}
            </select>
          </Field>
        )}
      </div>
      <Field label="Incident summary" required>
        <input required maxLength={300} value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Finance floor router down — payment processing blocked" />
      </Field>
      <Field label="Details & impact" required>
        <textarea required rows={4} maxLength={4000} value={description} onChange={e => setDescription(e.target.value)} placeholder="Describe what failed, when it started, and which operations were impacted." />
      </Field>
      <Field label="Attach proof / screenshot / document (optional)" hint="PDF, Word, Excel, JPG, PNG or WEBP · max 15 MB each · up to 5 files.">
        <input type="file" multiple accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.jpg,.jpeg,.png,.webp" onChange={e => setFiles(Array.from(e.target.files || []).slice(0, 5))} />
      </Field>
    </div>
    <div className="modal-footer">
      <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>Cancel</button>
      <button className="btn btn-primary" disabled={busy}>{busy ? 'Reporting…' : 'Report incident'}</button>
    </div>
  </form>;
}

function DirectDeductionForm({ data, onClose, onSaved }) {
  const supervised = data.assignments.filter(a => a.can_supervise);
  const defaultAsgn = supervised[0] || null;
  const defaultTargets = (defaultAsgn?.target_tasks || []).filter(t => t.can_supervise);
  const [assignmentId, setAssignmentId] = useState(defaultAsgn ? String(defaultAsgn.id) : '');
  const [targetTaskId, setTargetTaskId] = useState(defaultTargets[0] ? String(defaultTargets[0].task_id) : '');
  const [title, setTitle] = useState('');
  const [deductionPct, setDeductionPct] = useState('5');
  const [reason, setReason] = useState('');
  const [severity, setSeverity] = useState('medium');
  const [files, setFiles] = useState([]);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const selectedAsgn = supervised.find(a => String(a.id) === String(assignmentId));
  const supervisedTasks = (selectedAsgn?.target_tasks || []).filter(t => t.can_supervise);

  function handleActivityChange(nextId) {
    setAssignmentId(nextId);
    const nextAsgn = supervised.find(a => String(a.id) === String(nextId));
    const nextTasks = (nextAsgn?.target_tasks || []).filter(t => t.can_supervise);
    setTargetTaskId(nextTasks[0] ? String(nextTasks[0].task_id) : '');
  }

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      let body;
      if (files.length > 0) {
        body = new FormData();
        body.append('work_assignment_id', assignmentId);
        if (targetTaskId) body.append('target_task_id', targetTaskId);
        body.append('title', title);
        body.append('deduction_pct', deductionPct);
        body.append('deduction_reason', reason);
        body.append('severity', severity);
        files.forEach(file => body.append('attachments[]', file));
      } else {
        body = {
          work_assignment_id: Number(assignmentId),
          target_task_id: targetTaskId ? Number(targetTaskId) : null,
          title,
          deduction_pct: Number(deductionPct),
          deduction_reason: reason,
          severity,
        };
      }
      const res = await request('/incidents/direct-deduction', { method: 'POST', body });
      await onSaved(res.message || 'Supervisor deduction recorded.');
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return <form onSubmit={submit}>
    <div className="modal-body">
      <ErrorBox error={error} />
      <Field label="Subordinate activity" required>
        <select required value={assignmentId} onChange={e => handleActivityChange(e.target.value)}>
          <option value="">Select supervised activity</option>
          {supervised.map(a => (
            <option key={a.id} value={a.id}>
              {a.assignee_name}{a.assignee_epf ? ` (${a.assignee_epf})` : ''} — {a.activity} [Activity: {a.confirmed_progress}%]
            </option>
          ))}
        </select>
      </Field>
      {supervisedTasks.length > 0 && (
        <Field
          label="Deduct from (Person)"
          hint={supervisedTasks.length > 1
            ? 'Choose the specific employee whose % should drop (other people on this activity will NOT be penalized), or apply to all owners.'
            : 'Applies directly to this person’s individual task.'}
        >
          <select value={targetTaskId} onChange={e => setTargetTaskId(e.target.value)}>
            {supervisedTasks.map(t => (
              <option key={t.task_id} value={t.task_id}>
                {t.assignee_name}{t.assignee_epf ? ` (${t.assignee_epf})` : ''} — {t.weight_pct}% share · Current: {t.confirmed_progress}%
              </option>
            ))}
            {supervisedTasks.length > 1 && <option value="">All assigned owners (entire activity)</option>}
          </select>
        </Field>
      )}
      <Field label="Deduction title" required>
        <input required maxLength={300} value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Unplanned LAN switch downtime — delayed response" />
      </Field>
      <div className="form-grid">
        <Field label="Performance deduction (%)" required hint={targetTaskId ? 'Deducted only from the selected person’s score.' : 'Deducted from this activity’s score.'}>
          <input type="number" min="0.01" max="100" step="0.01" required value={deductionPct} onChange={e => setDeductionPct(e.target.value)} />
        </Field>
        <Field label="Severity" required>
          <select value={severity} onChange={e => setSeverity(e.target.value)}>
            <option value="critical">Critical</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
        </Field>
      </div>
      <Field label="Supervisor reason (mandatory for audit)" required>
        <textarea required rows={4} maxLength={2000} value={reason} onChange={e => setReason(e.target.value)} placeholder="State the specific performance gap, SLA failure or quality issue observed." />
      </Field>
      <Field label="Supporting proof (optional)" hint="PDF, Word, Excel, JPG, PNG or WEBP · max 15 MB each.">
        <input type="file" multiple accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.jpg,.jpeg,.png,.webp" onChange={e => setFiles(Array.from(e.target.files || []).slice(0, 5))} />
      </Field>
    </div>
    <div className="modal-footer">
      <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>Cancel</button>
      <button className="btn btn-primary" disabled={busy || !assignmentId}>{busy ? 'Recording…' : 'Record deduction'}</button>
    </div>
  </form>;
}

function ResolveIncidentForm({ incident, onClose, onSaved }) {
  const [note, setNote] = useState('');
  const [files, setFiles] = useState([]);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      let body;
      if (files.length > 0) {
        body = new FormData();
        body.append('resolution_note', note);
        files.forEach(file => body.append('attachments[]', file));
      } else {
        body = { resolution_note: note };
      }
      const res = await request(`/incidents/${incident.id}/resolve`, { method: 'POST', body });
      await onSaved(res.message || 'Incident marked resolved.');
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return <form onSubmit={submit}>
    <div className="modal-body">
      <ErrorBox error={error} />
      <Field label="Root cause & resolution summary" required>
        <textarea required rows={4} maxLength={4000} value={note} onChange={e => setNote(e.target.value)} placeholder="Explain what caused the issue and how it was restored." />
      </Field>
      <Field label="Attach repair / restoration proof (optional)" hint="PDF, Word, Excel, JPG, PNG or WEBP · max 15 MB each.">
        <input type="file" multiple accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.jpg,.jpeg,.png,.webp" onChange={e => setFiles(Array.from(e.target.files || []).slice(0, 5))} />
      </Field>
    </div>
    <div className="modal-footer">
      <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>Cancel</button>
      <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Mark resolved'}</button>
    </div>
  </form>;
}

function DeductIncidentForm({ incident, assignments, onClose, onSaved }) {
  const deptAssignments = assignments.filter(a => String(a.department_id) === String(incident.responsible_department_id) && a.can_supervise);
  const [assignmentId, setAssignmentId] = useState(incident.work_assignment_id ? String(incident.work_assignment_id) : (deptAssignments[0] ? String(deptAssignments[0].id) : ''));
  const [targetTaskId, setTargetTaskId] = useState(incident.target_task_id ? String(incident.target_task_id) : '');
  const [deductionPct, setDeductionPct] = useState(String(Number(incident.deduction_pct) > 0 ? incident.deduction_pct : (incident.suggested_deduction_pct ?? 0)));
  const [reason, setReason] = useState(incident.deduction_reason || '');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const selectedAsgn = deptAssignments.find(a => String(a.id) === String(assignmentId));
  const supervisedTasks = (selectedAsgn?.target_tasks || []).filter(t => t.can_supervise);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await request(`/incidents/${incident.id}/deduction`, {
        method: 'POST',
        body: {
          work_assignment_id: assignmentId ? Number(assignmentId) : null,
          target_task_id: targetTaskId ? Number(targetTaskId) : null,
          deduction_pct: Number(deductionPct),
          deduction_reason: reason,
        },
      });
      await onSaved(res.message || 'Supervisor deduction saved.');
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return <form onSubmit={submit}>
    <div className="modal-body">
      <ErrorBox error={error} />
      <div className="form-note">
        <Clock3 size={17} />
        <span>
          Downtime: <strong>{incident.downtime_hours}h</strong>
          {incident.sla_hours ? ` · SLA target: ${incident.sla_hours}h (${incident.sla_breached ? 'Breached' : 'Within SLA'})` : ''}
          {' · '}Suggested deduction: <strong>{incident.suggested_deduction_pct}%</strong> (Enter 0% if resolved satisfactorily with no penalty).
        </span>
      </div>
      <Field label="Activity to deduct from" hint="Optional if recording 0% / informational closure.">
        <select value={assignmentId} onChange={e => { setAssignmentId(e.target.value); setTargetTaskId(''); }}>
          <option value="">None (close without linking an activity)</option>
          {deptAssignments.map(a => (
            <option key={a.id} value={a.id}>{a.assignee_name} — {a.activity} ({a.confirmed_progress}%)</option>
          ))}
        </select>
      </Field>
      {supervisedTasks.length > 0 && (
        <Field label="Deduct from (Person)" hint="Select a specific individual so others on this activity keep their full score, or apply to the entire activity.">
          <select value={targetTaskId} onChange={e => setTargetTaskId(e.target.value)}>
            <option value="">All assigned owners (entire activity)</option>
            {supervisedTasks.map(t => (
              <option key={t.task_id} value={t.task_id}>
                {t.assignee_name}{t.assignee_epf ? ` (${t.assignee_epf})` : ''} — {t.weight_pct}% share · Current: {t.confirmed_progress}%
              </option>
            ))}
          </select>
        </Field>
      )}
      <Field label="Final supervisor deduction (%)" required>
        <input type="number" min="0" max="100" step="0.5" required value={deductionPct} onChange={e => setDeductionPct(e.target.value)} />
      </Field>
      <Field label="Supervisor decision reason" required>
        <textarea required rows={4} maxLength={2000} value={reason} onChange={e => setReason(e.target.value)} placeholder="Explain the performance decision and deduction amount." />
      </Field>
    </div>
    <div className="modal-footer">
      <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>Cancel</button>
      <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save supervisor decision'}</button>
    </div>
  </form>;
}

function DisputeIncidentForm({ incident, onClose, onSaved }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await request(`/incidents/${incident.id}/dispute`, { method: 'POST', body: { reason } });
      await onSaved(res.message || 'Incident marked as disputed.');
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return <form onSubmit={submit}>
    <div className="modal-body">
      <ErrorBox error={error} />
      <Field label="Reason for dispute" required>
        <textarea required rows={4} maxLength={2000} value={reason} onChange={e => setReason(e.target.value)} placeholder="Explain why this incident was not caused by your department or service." />
      </Field>
    </div>
    <div className="modal-footer">
      <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>Cancel</button>
      <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Confirm dispute'}</button>
    </div>
  </form>;
}
