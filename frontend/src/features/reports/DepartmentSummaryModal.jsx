import { useEffect, useState } from 'react';
import { CheckCircle2, FileDown, FileSpreadsheet, LoaderCircle, Lock, Printer } from 'lucide-react';
import { request } from '../../services/api.js';
import { Badge, ErrorBox, Modal } from '../../components/ui.jsx';
import { buildDepartmentCsv, buildDepartmentSummaryHtml } from './departmentSummaryFormat.js';
import './department-summary.css';

const fmtPct = value => value === null || value === undefined ? '—' : `${Number(Number(value).toFixed(2))}%`;

export default function DepartmentSummaryModal({ departments = [], initialDepartmentId, initialYear, onClose }) {
  const defaultDept = initialDepartmentId || departments[0]?.id || '';
  const [departmentId, setDepartmentId] = useState(String(defaultDept));
  const [year, setYear] = useState(String(initialYear || new Date().getFullYear()));
  const [data, setData] = useState(null);
  const [selectedSnapshotId, setSelectedSnapshotId] = useState('live');
  const [snapshotRecord, setSnapshotRecord] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState('');
  const [freezePeriod, setFreezePeriod] = useState('Q1');
  const [freezeNote, setFreezeNote] = useState('');
  const [freezing, setFreezing] = useState(false);

  async function loadSummary(dept, yr) {
    if (!dept || !yr) return;
    setLoading(true);
    setError(null);
    setSelectedSnapshotId('live');
    setSnapshotRecord(null);
    try {
      const result = await request(`/reports/department/${dept}/${yr}`);
      setData(result);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadSummary(departmentId, year);
  }, [departmentId, year]);

  async function selectView(value) {
    setSelectedSnapshotId(value);
    setNotice('');
    if (value === 'live') {
      setSnapshotRecord(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const result = await request(`/reports/appraisals/${value}`);
      setSnapshotRecord(result);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }

  async function freezeAppraisal(e) {
    e.preventDefault();
    setFreezing(true);
    setError(null);
    setNotice('');
    const currentFrozen = new Set((data?.snapshots || []).map(s => s.period_code));
    const openPeriods = Object.keys(data?.periods || {}).filter(code => !currentFrozen.has(code));
    const periodToFreeze = openPeriods.includes(freezePeriod) ? freezePeriod : (openPeriods[0] || freezePeriod);
    try {
      const res = await request('/reports/appraisals/freeze', {
        method: 'POST',
        body: {
          department_id: Number(departmentId),
          year: Number(year),
          period_code: periodToFreeze,
          note: freezeNote || null,
        },
      });
      setFreezeNote('');
      setNotice(res.message || 'Appraisal period frozen.');
      await loadSummary(departmentId, year);
    } catch (err) {
      setError(err);
    } finally {
      setFreezing(false);
    }
  }

  const activeSummary = snapshotRecord ? snapshotRecord.snapshot : data;
  const activeMeta = snapshotRecord || null;

  function exportCsv() {
    if (!activeSummary) return;
    const csv = buildDepartmentCsv(activeSummary, activeMeta);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const slug = String(activeSummary.department?.code || activeSummary.department?.name || 'department').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    a.href = url;
    a.download = `cpstl-${slug}-${activeSummary.year}-${activeMeta ? activeMeta.period_code.toLowerCase() : 'live'}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setNotice('Excel CSV summary exported.');
  }

  function printPdf() {
    if (!activeSummary) return;
    const logoUrl = `${window.location.origin}/cpstl-logo.png`;
    const html = buildDepartmentSummaryHtml(activeSummary, logoUrl, activeMeta);
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      setTimeout(() => { iframe.remove(); }, 1000);
    };

    iframe.onload = () => {
      try {
        const win = iframe.contentWindow;
        if (!win) { cleanup(); return; }
        win.addEventListener?.('afterprint', cleanup, { once: true });
        win.focus();
        setTimeout(() => {
          try { win.print(); } finally { setTimeout(cleanup, 2500); }
        }, 120);
      } catch {
        cleanup();
      }
    };

    iframe.srcdoc = html;
  }

  const frozenCodes = new Set((data?.snapshots || []).map(s => s.period_code));
  const availablePeriods = Object.entries(data?.periods || {}).filter(([code]) => !frozenCodes.has(code));

  return (
    <Modal
      className="dept-summary-modal"
      title="Department bulk summary & quarterly appraisal freeze"
      subtitle={activeSummary?.department ? `${activeSummary.department.name} · ${activeSummary.year}` : 'Export Excel CSV / PDF or freeze official quarterly snapshots'}
      onClose={onClose}
    >
      <div className="modal-body">
        <div className="dept-summary-toolbar">
          <div className="dept-summary-controls">
            {departments.length > 1 && (
              <label>
                Department
                <select value={departmentId} onChange={e => setDepartmentId(e.target.value)}>
                  {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </label>
            )}
            <label>
              Year
              <input type="number" min="2000" max="2100" value={year} onChange={e => setYear(e.target.value)} style={{ width: 92 }} />
            </label>
            {data && (
              <label>
                View live or frozen snapshot
                <select value={selectedSnapshotId} onChange={e => selectView(e.target.value)}>
                  <option value="live">Live current scores</option>
                  {(data.snapshots || []).map(snap => (
                    <option key={snap.id} value={String(snap.id)}>
                      🔒 {snap.period_label} ({String(snap.frozen_at || '').slice(0, 10)})
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <div className="dept-summary-actions">
            <button type="button" className="btn btn-secondary" disabled={loading || !activeSummary} onClick={exportCsv}>
              <FileSpreadsheet size={16} />Export Excel (CSV)
            </button>
            <button type="button" className="btn btn-primary" disabled={loading || !activeSummary} onClick={printPdf}>
              <Printer size={16} />Print / Save PDF
            </button>
          </div>
        </div>

        <ErrorBox error={error} />
        {notice && <p className="form-note" role="status"><CheckCircle2 size={16} /><span>{notice}</span></p>}

        {activeMeta && (
          <div className="dept-summary-frozen-banner">
            <Lock size={16} />
            <span>
              <strong>Immutable Frozen Snapshot:</strong> {activeMeta.period_label} · Frozen on {String(activeMeta.frozen_at || '').slice(0, 16)} by {activeMeta.frozen_by_name}
              {activeMeta.note ? ` · Note: ${activeMeta.note}` : ''}
            </span>
          </div>
        )}

        {loading ? (
          <div className="content-loading"><LoaderCircle className="spin" /><p>Preparing department summary…</p></div>
        ) : activeSummary && <>
          <div className="dept-summary-kpis">
            <div className="dept-summary-kpi"><small>Department Staff</small><strong>{activeSummary.totals?.total_people ?? 0}</strong></div>
            <div className="dept-summary-kpi"><small>Staff Scored</small><strong>{activeSummary.totals?.people_with_work ?? 0}</strong></div>
            <div className="dept-summary-kpi"><small>Dept Avg Confirmed</small><strong>{fmtPct(activeSummary.totals?.average_confirmed_pct)}</strong></div>
            <div className="dept-summary-kpi"><small>Supervisor Deductions</small><strong>{activeSummary.totals?.total_deductions ?? 0}</strong></div>
          </div>

          {data?.can_freeze && selectedSnapshotId === 'live' && availablePeriods.length > 0 && (
            <form className="dept-summary-freeze-box" onSubmit={freezeAppraisal}>
              <strong><Lock size={14} style={{ verticalAlign: 'middle', marginRight: 6 }} />Freeze Official Appraisal Snapshot (Immutable)</strong>
              <p style={{ margin: '3px 0 0', fontSize: 12.5, color: '#78350f' }}>
                Permanently locks the current department scores for HR / appraisal review. Future edits will not alter a frozen snapshot.
              </p>
              <div className="dept-summary-freeze-row">
                <select value={availablePeriods.some(([c]) => c === freezePeriod) ? freezePeriod : availablePeriods[0][0]} onChange={e => setFreezePeriod(e.target.value)}>
                  {availablePeriods.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
                </select>
                <input
                  placeholder="Optional appraisal freeze note (e.g. Q1 HR review sign-off)"
                  maxLength={1000}
                  value={freezeNote}
                  onChange={e => setFreezeNote(e.target.value)}
                />
                <button className="btn btn-primary btn-small" disabled={freezing}>
                  <Lock size={14} />{freezing ? 'Freezing…' : 'Freeze period'}
                </button>
              </div>
            </form>
          )}

          <div className="table-scroll">
            <table className="dept-summary-table">
              <thead>
                <tr>
                  <th>EPF</th>
                  <th>Name &amp; Designation</th>
                  <th>Role</th>
                  <th className="num">Items</th>
                  <th className="num">Confirmed %</th>
                  <th className="num">Timeliness %</th>
                  <th className="num">Deductions</th>
                  <th className="num">Monthly KPIs</th>
                </tr>
              </thead>
              <tbody>
                {(activeSummary.people || []).map(person => (
                  <tr key={person.user_id}>
                    <td><code>{person.employee_number || '—'}</code></td>
                    <td>
                      <strong>{person.name}</strong>
                      <div style={{ fontSize: 12, color: '#64748b' }}>{person.designation || '—'}{person.grade ? ` · Grade ${person.grade}` : ''}</div>
                    </td>
                    <td><Badge>{person.responsibility === 'hof' ? 'HOF' : person.responsibility === 'manager' ? 'Manager' : 'Employee'}</Badge></td>
                    <td className="num">{person.responsibility_count}</td>
                    <td className="num"><strong>{fmtPct(person.confirmed_completion)}</strong></td>
                    <td className="num">{fmtPct(person.timeliness_score)}</td>
                    <td className="num" style={{ color: Number(person.deduction_total_pct) > 0 ? '#b91c1c' : undefined }}>
                      {Number(person.deduction_total_pct) > 0 ? `-${person.deduction_total_pct}% (${person.deduction_count})` : '0%'}
                    </td>
                    <td className="num">{person.monthly_approved} / {person.monthly_submissions}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>}
      </div>
      <div className="modal-footer">
        <button type="button" className="btn btn-secondary" onClick={onClose}>Close</button>
        {activeSummary && (
          <button type="button" className="btn btn-primary" onClick={printPdf}>
            <FileDown size={15} />Download / Print PDF
          </button>
        )}
      </div>
    </Modal>
  );
}
