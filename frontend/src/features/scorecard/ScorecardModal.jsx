import { useEffect, useState } from 'react';
import { CheckCircle2, ClipboardList, FileDown, LoaderCircle, Printer, RotateCcw, Save, Send } from 'lucide-react';
import { request } from '../../services/api.js';
import { Badge, Empty, ErrorBox, Modal } from '../../components/ui.jsx';
import {
  bscStyle,
  buildScorecardHtml,
  computeRowSpans,
  fmtPct,
  scorecardRowKey,
  statusLabel,
} from './scorecardFormat.js';
import './scorecard.css';

function buildInitialSelfEvals(result) {
  const savedRows = result?.appraisal?.kpi_self_scores || {};
  const rows = {};
  for (const row of result?.rows || []) {
    const key = scorecardRowKey(row);
    if (savedRows[key] !== undefined && savedRows[key] !== null && savedRows[key] !== '') {
      rows[key] = String(Number(Number(savedRows[key]).toFixed(2)));
    } else {
      const earned = Number(row.achieved_contribution_pct ?? 0);
      rows[key] = Number.isFinite(earned) ? String(Number(earned.toFixed(2))) : '';
    }
  }
  const savedExtra = result?.appraisal?.extra_self_scores || {};
  const extra = {};
  for (const item of result?.extra_work || []) {
    if (savedExtra[item.ref] !== undefined && savedExtra[item.ref] !== null && savedExtra[item.ref] !== '') {
      extra[item.ref] = String(Number(Number(savedExtra[item.ref]).toFixed(2)));
    } else {
      const bonus = Number(item.earned_bonus ?? 0);
      extra[item.ref] = Number.isFinite(bonus) ? String(Number(bonus.toFixed(2))) : '';
    }
  }
  return { rows, extra };
}

function buildAutoSelfEvals(result) {
  const rows = {};
  for (const row of result?.rows || []) {
    const earned = Number(row.achieved_contribution_pct ?? 0);
    rows[scorecardRowKey(row)] = Number.isFinite(earned) ? String(Number(earned.toFixed(2))) : '';
  }
  const extra = {};
  for (const item of result?.extra_work || []) {
    const bonus = Number(item.earned_bonus ?? 0);
    extra[item.ref] = Number.isFinite(bonus) ? String(Number(bonus.toFixed(2))) : '';
  }
  return { rows, extra };
}

function gradeForScore(score) {
  if (score === null || score === undefined || !Number.isFinite(score)) return '—';
  if (score >= 81) return 'Outstanding (A)';
  if (score >= 66) return 'Excellent (B)';
  return 'Good (C)';
}

export default function ScorecardModal({ ownerId, ownerName = '', initialYear, onClose }) {
  const [year, setYear] = useState(() => Number(initialYear) || new Date().getFullYear());
  const [data, setData] = useState(null);
  const [selfEvals, setSelfEvals] = useState({ rows: {}, extra: {} });
  const [appraisal, setAppraisal] = useState(null);
  const [canEditSelf, setCanEditSelf] = useState(false);
  const [canEditSup, setCanEditSup] = useState(false);
  const [showAppraisal, setShowAppraisal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [printing, setPrinting] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setNotice('');
    Promise.all([
      request(`/scorecard/${ownerId}/${year}`),
      request(`/appraisals/${ownerId}/${year}`).catch(() => null),
    ])
      .then(([result, appRes]) => {
        if (!active) return;
        const mergedAppraisal = appRes?.appraisal || result?.appraisal || null;
        setData({ ...result, appraisal: mergedAppraisal });
        setAppraisal(mergedAppraisal);
        setCanEditSelf(Boolean(appRes?.can_edit_self));
        setCanEditSup(Boolean(appRes?.can_edit_supervisor));
        setSelfEvals(buildInitialSelfEvals({ ...result, appraisal: mergedAppraisal }));
      })
      .catch(err => {
        if (active) {
          setError(err);
          setData(null);
          setAppraisal(null);
          setSelfEvals({ rows: {}, extra: {} });
        }
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [ownerId, year]);

  function updateRowSelfEval(rowKey, value) {
    setSelfEvals(prev => ({ ...prev, rows: { ...prev.rows, [rowKey]: value } }));
    setNotice('');
  }

  function updateExtraSelfEval(ref, value) {
    setSelfEvals(prev => ({ ...prev, extra: { ...prev.extra, [ref]: value } }));
    setNotice('');
  }

  function updateCompetency(no, field, value) {
    setAppraisal(prev => {
      if (!prev) return prev;
      return {
        ...prev,
        competencies: (prev.competencies || []).map(c => (c.no === no ? { ...c, [field]: value === '' ? null : Number(value) } : c)),
      };
    });
    setNotice('');
  }

  function updateAppraisalField(field, value) {
    setAppraisal(prev => (prev ? { ...prev, [field]: value } : prev));
    setNotice('');
  }

  function resetAutoSelfEvals() {
    if (data) {
      setSelfEvals(buildAutoSelfEvals(data));
      setNotice('Reset to auto-calculated percentages. Click Save to persist.');
    }
  }

  async function saveAppraisal(submitAction = 'draft') {
    if (!data || saving || (!canEditSelf && !canEditSup)) return;
    setSaving(true);
    setError(null);
    setNotice('');
    try {
      const res = await request(`/appraisals/${ownerId}/${year}`, {
        method: 'PUT',
        body: {
          kpi_self_scores: selfEvals.rows,
          extra_self_scores: selfEvals.extra,
          competencies: (appraisal?.competencies || []).map(c => ({
            no: c.no,
            self_rating: c.self_rating,
            supervisor_rating: c.supervisor_rating,
          })),
          kpi_supervisor_total: appraisal?.kpi_supervisor_total ?? null,
          training_employee: appraisal?.training_employee ?? '',
          training_supervisor: appraisal?.training_supervisor ?? '',
          transfer_employee: appraisal?.transfer_employee ?? '',
          transfer_supervisor: appraisal?.transfer_supervisor ?? '',
          appraisee_comment: appraisal?.appraisee_comment ?? '',
          appraisee_agreed: appraisal?.appraisee_agreed ?? '',
          submit_action: submitAction,
        },
      });
      setAppraisal(res.appraisal);
      setData(prev => (prev ? { ...prev, appraisal: res.appraisal } : prev));
      setNotice(res.message || 'Saved successfully.');
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  }

  function printPdf() {
    if (!data || printing) return;
    setPrinting(true);
    const html = buildScorecardHtml(data, '/cpstl-logo.png', selfEvals, computedAppraisalForPrint);
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.visibility = 'hidden';
    iframe.style.pointerEvents = 'none';

    let cleaned = false;
    let fallbackTimer = null;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      if (fallbackTimer) clearTimeout(fallbackTimer);
      window.removeEventListener('focus', cleanup);
      setPrinting(false);
      setTimeout(() => {
        iframe.remove();
        window.focus();
      }, 250);
    };

    fallbackTimer = setTimeout(cleanup, 5000);
    iframe.onload = () => {
      try {
        const win = iframe.contentWindow;
        if (!win) { cleanup(); return; }
        win.addEventListener?.('afterprint', cleanup, { once: true });
        window.addEventListener('focus', cleanup, { once: true });
        win.focus();
        win.print();
      } catch {
        // Fallback cleanup below handles any print error
      } finally {
        cleanup();
      }
    };
    iframe.srcdoc = html;
    document.body.appendChild(iframe);
  }

  const rows = data?.rows || [];
  const extraWork = data?.extra_work || [];
  const extraSummary = data?.extra_work_summary || null;
  const { bscSpans, kpaSpans } = computeRowSpans(rows);

  const rowSelfValues = rows.map(row => selfEvals.rows[scorecardRowKey(row)]);
  const hasAnyRowSelf = rowSelfValues.some(v => v !== '' && v !== null && v !== undefined && Number.isFinite(Number(v)));
  const rowSelfTotal = rowSelfValues.reduce((sum, v) => (v !== '' && v !== null && v !== undefined && Number.isFinite(Number(v)) ? sum + Number(v) : sum), 0);

  const extraSelfValues = extraWork.map(item => selfEvals.extra[item.ref]);
  const hasAnyExtraSelf = extraSelfValues.some(v => v !== '' && v !== null && v !== undefined && Number.isFinite(Number(v)));
  const extraSelfTotal = extraSelfValues.reduce((sum, v) => (v !== '' && v !== null && v !== undefined && Number.isFinite(Number(v)) ? sum + Number(v) : sum), 0);

  const compList = appraisal?.competencies || [];
  const compSelfSum = compList.reduce((sum, c) => sum + (c.self_rating !== null && c.self_rating !== undefined && c.self_rating !== '' ? Number(c.self_rating) : 0), 0);
  const hasCompSelf = compList.some(c => c.self_rating !== null && c.self_rating !== undefined && c.self_rating !== '');
  const compSupSum = compList.reduce((sum, c) => sum + (c.supervisor_rating !== null && c.supervisor_rating !== undefined && c.supervisor_rating !== '' ? Number(c.supervisor_rating) : 0), 0);
  const hasCompSup = compList.some(c => c.supervisor_rating !== null && c.supervisor_rating !== undefined && c.supervisor_rating !== '');

  const finalSelfScore = (hasAnyRowSelf || hasCompSelf) ? Number(((hasAnyRowSelf ? rowSelfTotal * 0.7 : 0) + (hasCompSelf ? compSelfSum : 0)).toFixed(2)) : null;
  const kpiSupTotalNum = appraisal?.kpi_supervisor_total !== null && appraisal?.kpi_supervisor_total !== undefined && appraisal?.kpi_supervisor_total !== '' ? Number(appraisal.kpi_supervisor_total) : null;
  const finalSupScore = (kpiSupTotalNum !== null || hasCompSup) ? Number((((kpiSupTotalNum ?? 0) * 0.7) + (hasCompSup ? compSupSum : 0)).toFixed(2)) : null;

  const computedAppraisalForPrint = appraisal ? {
    ...appraisal,
    kpi_self_total: hasAnyRowSelf ? Number(rowSelfTotal.toFixed(2)) : appraisal.kpi_self_total,
    competency_self_total: hasCompSelf ? Number(compSelfSum.toFixed(2)) : null,
    competency_supervisor_total: hasCompSup ? Number(compSupSum.toFixed(2)) : null,
    final_self_score: finalSelfScore,
    final_supervisor_score: finalSupScore,
  } : null;

  const canSaveAny = canEditSelf || canEditSup;
  const statusBadgeTone = appraisal?.status === 'reviewed' ? 'mint' : appraisal?.status === 'self_submitted' ? 'neutral' : 'draft';
  const statusBadgeLabel = appraisal?.status === 'reviewed' ? 'Reviewed' : appraisal?.status === 'self_submitted' ? 'Self submitted' : 'Draft';

  return <Modal
    title="KPI Performance Scorecard PDF"
    subtitle={data ? `${data.person.name} · EPF ${data.person.employee_number || '—'} · ${data.person.department_name}` : (ownerName || 'Preparing scorecard…')}
    className="scorecard-modal"
    onClose={onClose}
  >
    <div className="modal-body scorecard-modal-body">
      <div className="scorecard-toolbar">
        <label className="scorecard-year-picker">
          <span>Performance year</span>
          <input
            aria-label="Scorecard performance year"
            type="number"
            min="2000"
            max="2100"
            value={year}
            onChange={event => setYear(Number(event.target.value) || new Date().getFullYear())}
          />
        </label>
        {data && <div className="scorecard-toolbar-actions">
          {appraisal && (
            <Badge tone={statusBadgeTone}>{statusBadgeLabel}</Badge>
          )}
          <button
            type="button"
            className={`btn ${showAppraisal ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setShowAppraisal(prev => !prev)}
          >
            <ClipboardList size={15} />
            {showAppraisal ? 'Hide Appraisal Part – I' : 'Appraisal Part – I'}
          </button>
          {(rows.length > 0 || extraWork.length > 0) && canEditSelf && (
            <button type="button" className="btn btn-secondary" onClick={resetAutoSelfEvals} title="Restore auto-calculated Self Evaluation percentages">
              <RotateCcw size={15} />
              Reset auto %
            </button>
          )}
          {canSaveAny && (
            <button type="button" className="btn btn-secondary" disabled={saving} onClick={() => saveAppraisal('draft')}>
              {saving ? <LoaderCircle size={15} className="spin" /> : <Save size={15} />}
              Save Evaluation
            </button>
          )}
          <button type="button" className="btn btn-primary" disabled={printing} onClick={printPdf}>
            {printing ? <LoaderCircle size={16} className="spin" /> : <Printer size={16} />}
            Print / Save as PDF
          </button>
        </div>}
      </div>

      {notice && <div className="sc-notice"><CheckCircle2 size={15} /><span>{notice}</span></div>}
      {error && <ErrorBox error={error} />}
      {loading && <div className="content-loading"><LoaderCircle className="spin" /><p>Building KPI scorecard table…</p></div>}

      {!loading && data && showAppraisal && appraisal && (
        <section className="sc-appraisal-editor" aria-label="Online Performance Appraisal Part I">
          <div className="sc-appraisal-head">
            <div>
              <h3>Performance Appraisal Part – I (Annexure 9)</h3>
              <p>Competencies (01–06) rated 1–5 (Max 30) · Weighted Final Score: KPI 70% + Competencies 30% = 100%.</p>
            </div>
            <div className="sc-final-summary-chips">
              <span>Self Final: <strong>{finalSelfScore !== null ? fmtPct(finalSelfScore) : '—'}</strong></span>
              <span>Supervisor Final: <strong>{finalSupScore !== null ? fmtPct(finalSupScore) : '—'}</strong></span>
              <span>Grade: <strong>{gradeForScore(finalSupScore ?? finalSelfScore)}</strong></span>
            </div>
          </div>

          <div className="sc-comp-grid">
            <div className="sc-comp-header">
              <span>No</span>
              <span>Competency</span>
              <span>Self (0–5)</span>
              <span>Supervisor (0–5)</span>
            </div>
            {compList.map(comp => (
              <div className="sc-comp-row" key={comp.no}>
                <span className="sc-comp-no">{comp.no}</span>
                <div className="sc-comp-desc">
                  <strong>{comp.title}</strong>
                  <small>{comp.description}</small>
                </div>
                <input
                  type="number"
                  min="0"
                  max="5"
                  step="0.5"
                  disabled={!canEditSelf}
                  aria-label={`Self rating for ${comp.title}`}
                  value={comp.self_rating ?? ''}
                  onChange={e => updateCompetency(comp.no, 'self_rating', e.target.value)}
                />
                <input
                  type="number"
                  min="0"
                  max="5"
                  step="0.5"
                  disabled={!canEditSup}
                  aria-label={`Supervisor rating for ${comp.title}`}
                  value={comp.supervisor_rating ?? ''}
                  onChange={e => updateCompetency(comp.no, 'supervisor_rating', e.target.value)}
                />
              </div>
            ))}
            <div className="sc-comp-total-row">
              <span />
              <strong>Total Competencies (Max 30)</strong>
              <strong>{hasCompSelf ? Number(compSelfSum.toFixed(2)) : '—'}</strong>
              <strong>{hasCompSup ? Number(compSupSum.toFixed(2)) : '—'}</strong>
            </div>
          </div>

          <div className="sc-app-fields-grid">
            <label className="sc-app-field">
              <span>Training &amp; Development Needs (Employee)</span>
              <textarea rows={2} disabled={!canEditSelf} value={appraisal.training_employee || ''} onChange={e => updateAppraisalField('training_employee', e.target.value)} placeholder="Request relevant courses or certifications…" />
            </label>
            <label className="sc-app-field">
              <span>Training Recommendations (Supervisor)</span>
              <textarea rows={2} disabled={!canEditSup} value={appraisal.training_supervisor || ''} onChange={e => updateAppraisalField('training_supervisor', e.target.value)} placeholder="Supervisor recommendations…" />
            </label>
            <label className="sc-app-field">
              <span>Transfers Request (Employee — if applicable)</span>
              <textarea rows={2} disabled={!canEditSelf} value={appraisal.transfer_employee || ''} onChange={e => updateAppraisalField('transfer_employee', e.target.value)} placeholder="Optional transfer request…" />
            </label>
            <label className="sc-app-field">
              <span>Transfers Justification (Supervisor)</span>
              <textarea rows={2} disabled={!canEditSup} value={appraisal.transfer_supervisor || ''} onChange={e => updateAppraisalField('transfer_supervisor', e.target.value)} placeholder="Optional justification…" />
            </label>
            <label className="sc-app-field sc-app-span2">
              <span>Comments of the Appraisee &amp; Acknowledgement</span>
              <textarea rows={2} disabled={!canEditSelf} value={appraisal.appraisee_comment || ''} onChange={e => updateAppraisalField('appraisee_comment', e.target.value)} placeholder="Your acknowledgement comments…" />
            </label>
            <div className="sc-app-agreed-row">
              <label>
                <span>Acknowledgement:</span>
                <select disabled={!canEditSelf} value={appraisal.appraisee_agreed || ''} onChange={e => updateAppraisalField('appraisee_agreed', e.target.value)}>
                  <option value="">Not selected</option>
                  <option value="agreed">Agreed</option>
                  <option value="disagreed">Disagreed</option>
                </select>
              </label>
              <div className="sc-app-actions">
                {canEditSelf && (
                  <button type="button" className="btn btn-primary btn-small" disabled={saving} onClick={() => saveAppraisal('submit_self')}>
                    <Send size={14} /> Submit Self Evaluation
                  </button>
                )}
                {canEditSup && (
                  <button type="button" className="btn btn-primary btn-small" disabled={saving} onClick={() => saveAppraisal('mark_reviewed')}>
                    <CheckCircle2 size={14} /> Save &amp; Mark Reviewed
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {!loading && data && <>
        <div className="scorecard-sheet-preview">
          <div className="sc-header">
            <div className="sc-brand">
              <img src="/cpstl-logo.png" alt="CPSTL logo" width="40" height="40" />
              <div>
                <strong>CPSTL</strong>
                <span>KPIs of {data.person.department_name} - {data.year}</span>
              </div>
            </div>
            <div className="sc-identity">
              <div><small>Name</small><strong>{data.person.name}</strong></div>
              <div><small>EPF / Role</small><strong>{data.person.employee_number || '—'} · {data.person.responsibility_title || data.person.designation || '—'}</strong></div>
              <div><small>Grade</small><strong>{data.person.grade || '—'}</strong></div>
              <div><small>Time Period</small><strong>01.01.{data.year} - 30.10.{data.year}</strong></div>
            </div>
            <div className="sc-period">
              <Badge tone="mint">{data.period_label}</Badge>
              <small>Generated {data.generated_at}</small>
            </div>
          </div>

          {!rows.length && !extraWork.length ? (
            <Empty icon={FileDown} title={`No assigned KPIs or tasks in ${data.year}`} text="Published plans, delegated KPIs, assigned activities and employee tasks for this year appear here automatically." />
          ) : rows.length > 0 && (
            <div className="table-scroll sc-table-wrap">
              <table className="sc-table">
                <colgroup>
                  <col style={{ width: '7%' }} />
                  <col style={{ width: '11%' }} />
                  <col style={{ width: '3%' }} />
                  <col style={{ width: '15%' }} />
                  <col style={{ width: '4.5%' }} />
                  <col style={{ width: '13.5%' }} />
                  <col style={{ width: '24.5%' }} />
                  <col style={{ width: '6%' }} />
                  <col style={{ width: '9.5%' }} />
                  <col style={{ width: '6%' }} />
                </colgroup>
                <thead>
                  <tr>
                    <th>Balance Scorecard</th>
                    <th>Key Performance Area (KPA / KRA)</th>
                    <th>Ref</th>
                    <th>KPI Measures (KRI)</th>
                    <th>Target ({data.year})</th>
                    <th>Source Document for Evaluation</th>
                    <th>Key Activities</th>
                    <th>KPI Measures</th>
                    <th>Self Evaluation</th>
                    <th>Supervisor</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, index) => {
                    const bsc = bscStyle(row.balance_scorecard);
                    return <tr key={`${row.plan_code}-${row.kpi_code}-${row.ref}`}>
                      {bscSpans[index] > 0 && <td rowSpan={bscSpans[index]} className="sc-bsc" style={{ background: bsc.bg, color: bsc.color }}>{row.balance_scorecard}</td>}
                      {kpaSpans[index] > 0 && <td rowSpan={kpaSpans[index]} className="sc-kpa"><strong>{row.kpa_title}</strong></td>}
                      <td className="sc-center">{row.ref}</td>
                      <td className="sc-kpi"><strong>{row.kpi_title}</strong><small>{row.kpi_code} · {row.source_kind}</small></td>
                      <td className="sc-center sc-target">—</td>
                      <td className="sc-doc">{row.source_document || '—'}</td>
                      <td className="sc-activities">
                        <ol>
                          {row.activities.map((act, actIndex) => <li key={act.id}>
                            <div className="sc-act-title"><strong>{actIndex + 1}.</strong> {act.title}</div>
                            <div className="sc-act-meta">
                              <span className="sc-chip sc-chip-weight">{fmtPct(act.within_kpi_pct)}</span>
                              <span className={`sc-chip ${act.confirmed_progress >= 100 ? 'sc-chip-ok' : act.confirmed_progress > 0 ? 'sc-chip-mid' : 'sc-chip-muted'}`}>Done: {fmtPct(act.confirmed_progress)}</span>
                            </div>
                          </li>)}
                        </ol>
                      </td>
                      <td className="sc-center sc-achieved"><strong>{fmtPct(row.kpi_weight_pct)}</strong></td>
                      <td className="sc-center sc-self-eval">
                        <div className="sc-self-input-wrap">
                          <input
                            type="number"
                            className="sc-self-input"
                            min="0"
                            max={row.kpi_weight_pct}
                            step="0.01"
                            aria-label={`Self evaluation percentage for KPI ${row.ref}`}
                            value={selfEvals.rows[scorecardRowKey(row)] ?? ''}
                            onChange={e => updateRowSelfEval(scorecardRowKey(row), e.target.value)}
                          />
                          <span className="sc-self-pct">%</span>
                        </div>
                        <small className="sc-self-cap">of {fmtPct(row.kpi_weight_pct)}</small>
                      </td>
                      <td className="sc-center sc-self-eval">&nbsp;</td>
                    </tr>;
                  })}
                </tbody>
                <tfoot>
                  <tr className="sc-total-row">
                    <td colSpan={7}>
                      TOTAL: {data.summary.total_kpas} KPAs · {data.summary.total_kpis} KPIs · {data.summary.total_items} Activities/Tasks
                    </td>
                    <td className="sc-center">{fmtPct(data.summary.total_weight_pct)}</td>
                    <td className="sc-center sc-self-eval sc-self-eval-total">{hasAnyRowSelf ? fmtPct(rowSelfTotal) : '\u00A0'}</td>
                    <td className="sc-center sc-self-eval">&nbsp;</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}

          {extraWork.length > 0 && (
            <div className="sc-extra-section">
              <div className="sc-extra-header">
                <strong>Additional / Extra Work (Bonus Marks)</strong>
                <span>Separate from 100% Planned KPI Total</span>
              </div>
              <div className="table-scroll sc-table-wrap sc-extra-table-wrap">
                <table className="sc-table">
                  <thead>
                    <tr>
                      <th>Ref</th>
                      <th>Additional / Extra Work Title</th>
                      <th>Assigned By</th>
                      <th>Weight / Bonus</th>
                      <th>Completed %</th>
                      <th>Status</th>
                      <th>Self Evaluation</th>
                    </tr>
                  </thead>
                  <tbody>
                    {extraWork.map(item => (
                      <tr key={item.id}>
                        <td className="sc-center"><strong>{item.ref}</strong></td>
                        <td className="sc-kpi">
                          <strong>{item.title}</strong>
                          {item.instructions && <small>{item.instructions}</small>}
                          {item.due_date && <small>Due: {item.due_date}</small>}
                        </td>
                        <td className="sc-doc">
                          <strong>{item.assigned_by_name || '—'}</strong>
                          {item.assigned_by_epf && <div><small>EPF {item.assigned_by_epf}</small></div>}
                        </td>
                        <td className="sc-center sc-achieved"><strong>{fmtPct(item.weight)}</strong></td>
                        <td className="sc-center sc-achieved">
                          <strong>{fmtPct(item.confirmed_progress)}</strong>
                          <small>Bonus +{fmtPct(item.earned_bonus)}</small>
                        </td>
                        <td className="sc-center">
                          <span className={`sc-chip ${item.confirmed_progress >= 100 ? 'sc-chip-ok' : item.confirmed_progress > 0 ? 'sc-chip-mid' : 'sc-chip-muted'}`}>
                            {statusLabel(item.status)}
                          </span>
                        </td>
                        <td className="sc-center sc-self-eval">
                          <div className="sc-self-input-wrap">
                            <input
                              type="number"
                              className="sc-self-input"
                              min="0"
                              max={item.weight}
                              step="0.01"
                              aria-label={`Self evaluation percentage for extra work ${item.ref}`}
                              value={selfEvals.extra[item.ref] ?? ''}
                              onChange={e => updateExtraSelfEval(item.ref, e.target.value)}
                            />
                            <span className="sc-self-pct">%</span>
                          </div>
                          <small className="sc-self-cap">of {fmtPct(item.weight)}</small>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="sc-total-row sc-extra-total-row">
                      <td colSpan={3}>
                        EXTRA WORK BONUS: {extraSummary?.total_items ?? extraWork.length} Additional Assignments ({extraSummary?.approved_items ?? 0} Approved) · Does not affect 100% Planned KPI Total
                      </td>
                      <td className="sc-center">{fmtPct(extraSummary?.total_weight ?? 0)}</td>
                      <td className="sc-center">
                        <strong>{fmtPct(extraSummary?.weighted_completion_pct ?? 0)}</strong>
                        <small style={{ color: '#cbd5e1', display: 'block', fontWeight: 400 }}>Bonus +{fmtPct(extraSummary?.earned_bonus ?? 0)}</small>
                      </td>
                      <td className="sc-center">Bonus</td>
                      <td className="sc-center sc-self-eval sc-self-eval-total">{hasAnyExtraSelf ? fmtPct(extraSelfTotal) : '\u00A0'}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}

          <div className="sc-legend">
            <span><strong>Monitoring Frequency:</strong> D - Daily | M - Monthly | QT - Quarterly | BA - Bi-Annually | A - Annually</span>
            <span>Confirmed % counts reviewer-approved work only.</span>
          </div>

          <div className="sc-signatures">
            <h3>Sign-off &amp; Approval Chain (Dynamic Reporting Hierarchy)</h3>
            <div className="sc-sig-grid">
              {data.signatories.map((sig, idx) => {
                const isMdSig = String(sig.role_label || '').toLowerCase().includes('managing director');
                return <article className="sc-sig-card" key={`${sig.user_id ?? 'role'}-${idx}`}>
                  <small className="sc-sig-role">{sig.role_label}</small>
                  <div className="sc-sig-space" aria-hidden="true" />
                  <div className="sc-sig-line" />
                  <strong>{sig.name}</strong>
                  <span>{!isMdSig && sig.employee_number ? `EPF ${sig.employee_number} · ` : ''}{sig.designation}</span>
                  {!isMdSig && sig.department && <small className="sc-sig-dept">{sig.department}</small>}
                  <span className="sc-sig-date">Date: ____ / ____ / 20____</span>
                </article>;
              })}
            </div>
          </div>
        </div>
      </>}
    </div>
    <div className="modal-footer">
      <button type="button" className="btn btn-secondary" onClick={onClose}>Close</button>
      {data && canSaveAny && <button type="button" className="btn btn-secondary" disabled={saving} onClick={() => saveAppraisal('draft')}>
        {saving ? <LoaderCircle size={16} className="spin" /> : <Save size={16} />}
        Save Evaluation
      </button>}
      {data && <button type="button" className="btn btn-primary" disabled={printing} onClick={printPdf}>
        {printing ? <LoaderCircle size={16} className="spin" /> : <Printer size={16} />}
        Print / Save as PDF
      </button>}
    </div>
  </Modal>;
}
