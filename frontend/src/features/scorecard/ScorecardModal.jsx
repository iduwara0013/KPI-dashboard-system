import { useEffect, useState } from 'react';
import { FileDown, LoaderCircle, Printer } from 'lucide-react';
import { request } from '../../services/api.js';
import { Badge, Empty, ErrorBox, Modal } from '../../components/ui.jsx';
import {
  bscStyle,
  buildScorecardHtml,
  computeRowSpans,
  fmtPct,
  formatTarget,
  frequencyCode,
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
    document.body.appendChild(iframe);

    const cleanup = () => {
      setPrinting(false);
      setTimeout(() => { iframe.remove(); }, 1000);
    };

    iframe.onload = () => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } finally {
        cleanup();
      }
    };
    iframe.srcdoc = html;
  }

  const rows = data?.rows || [];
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

          {!rows.length ? (
            <Empty icon={FileDown} title={`No assigned KPIs or tasks in ${data.year}`} text="Published plans, delegated KPIs, assigned activities and employee tasks for this year appear here automatically." />
          ) : (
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
                    <th>KPA %</th>
                    <th>KPI %</th>
                    <th>Achieved %</th>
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
                      <td className="sc-center sc-target">{formatTarget(row.target_value, row.target_unit)}</td>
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
                      {kpaSpans[index] > 0 && <td rowSpan={kpaSpans[index]} className="sc-center sc-achieved"><strong>{fmtPct(row.kpa_weight_pct)}</strong>{row.kpa_confirmed_pct !== undefined && <small>Done: {fmtPct(row.kpa_confirmed_pct)}</small>}</td>}
                      <td className="sc-center sc-achieved"><strong>{fmtPct(row.kpi_weight_pct)}</strong>{row.kpi_within_kpa_pct !== undefined && <small>{fmtPct(row.kpi_within_kpa_pct)} of KPA</small>}</td>
                      <td className="sc-center sc-achieved"><strong>{fmtPct(row.confirmed_progress)}</strong><small>Earned {fmtPct(row.achieved_contribution_pct)}</small></td>
                    </tr>;
                  })}
                </tbody>
                <tfoot>
                  <tr className="sc-total-row">
                    <td colSpan={8}>
                      TOTAL: {data.summary.total_kpas} KPAs · {data.summary.total_kpis} KPIs · {data.summary.total_items} Activities/Tasks ({data.summary.approved_items} Approved) · Reported {fmtPct(data.summary.overall_reported_pct)}
                    </td>
                    <td className="sc-center">{fmtPct(data.summary.total_weight_pct)}</td>
                    <td className="sc-center">{fmtPct(data.summary.total_weight_pct)}</td>
                    <td className="sc-center">{fmtPct(data.summary.overall_confirmed_pct)}</td>
                  </tr>
                </tfoot>
              </table>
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
