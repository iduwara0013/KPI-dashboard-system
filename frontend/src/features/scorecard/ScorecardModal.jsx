import { useEffect, useState } from 'react';
import { FileDown, LoaderCircle, Printer } from 'lucide-react';
import { request } from '../../services/api.js';
import { Badge, Empty, ErrorBox, Modal } from '../../components/ui.jsx';
import {
  bscStyle,
  buildScorecardHtml,
  computeRowSpans,
  fmtPct,
  frequencyCode,
  statusLabel,
} from './scorecardFormat.js';
import './scorecard.css';

export default function ScorecardModal({ ownerId, ownerName = '', initialYear, onClose }) {
  const [year, setYear] = useState(() => Number(initialYear) || new Date().getFullYear());
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [printing, setPrinting] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    request(`/scorecard/${ownerId}/${year}`)
      .then(result => { if (active) setData(result); })
      .catch(err => { if (active) { setError(err); setData(null); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [ownerId, year]);

  function printPdf() {
    if (!data || printing) return;
    setPrinting(true);
    const html = buildScorecardHtml(data, '/cpstl-logo.png');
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
          <button type="button" className="btn btn-primary" disabled={printing} onClick={printPdf}>
            {printing ? <LoaderCircle size={16} className="spin" /> : <Printer size={16} />}
            Print / Save as PDF
          </button>
        </div>}
      </div>

      {error && <ErrorBox error={error} />}
      {loading && <div className="content-loading"><LoaderCircle className="spin" /><p>Building KPI scorecard table…</p></div>}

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
                <thead>
                  <tr>
                    <th>Balance Scorecard</th>
                    <th>Key Performance Area (KPA / KRA)</th>
                    <th>Ref</th>
                    <th>KPI Measures (KRI)</th>
                    <th>Target ({data.year})</th>
                    <th>Source Document for Evaluation</th>
                    <th>Key Activities</th>
                    <th>Freq</th>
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
                      <td className="sc-center">{frequencyCode(row.frequency)}</td>
                      <td className="sc-center sc-achieved"><strong>{fmtPct(row.kpi_weight_pct)}</strong></td>
                      <td className="sc-center sc-self-eval">&nbsp;</td>
                      <td className="sc-center sc-self-eval">&nbsp;</td>
                    </tr>;
                  })}
                </tbody>
                <tfoot>
                  <tr className="sc-total-row">
                    <td colSpan={8}>
                      TOTAL: {data.summary.total_kpas} KPAs · {data.summary.total_kpis} KPIs · {data.summary.total_items} Activities/Tasks ({data.summary.approved_items} Approved) · Reported {fmtPct(data.summary.overall_reported_pct)}
                    </td>
                    <td className="sc-center">{fmtPct(data.summary.total_weight_pct)}</td>
                    <td className="sc-center sc-self-eval">&nbsp;</td>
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
                        <td className="sc-center sc-self-eval">&nbsp;</td>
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
                      <td className="sc-center sc-self-eval">&nbsp;</td>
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
              {data.signatories.map((sig, idx) => <article className="sc-sig-card" key={`${sig.user_id ?? 'role'}-${idx}`}>
                <small className="sc-sig-role">{sig.role_label}</small>
                <div className="sc-sig-space" aria-hidden="true" />
                <div className="sc-sig-line" />
                <strong>{sig.name}</strong>
                <span>{sig.employee_number ? `EPF ${sig.employee_number} · ` : ''}{sig.designation}</span>
                {sig.department && <small className="sc-sig-dept">{sig.department}</small>}
                <span className="sc-sig-date">Date: ____ / ____ / 20____</span>
              </article>)}
            </div>
          </div>
        </div>
      </>}
    </div>
    <div className="modal-footer">
      <button type="button" className="btn btn-secondary" onClick={onClose}>Close</button>
      {data && <button type="button" className="btn btn-primary" disabled={printing} onClick={printPdf}>
        {printing ? <LoaderCircle size={16} className="spin" /> : <Printer size={16} />}
        Print / Save as PDF
      </button>}
    </div>
  </Modal>;
}
