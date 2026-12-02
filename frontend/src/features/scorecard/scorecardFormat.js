export function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function fmtPct(value) {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) return '0%';
  return `${Number(num.toFixed(2))}%`;
}

export function frequencyCode(frequency) {
  const text = String(frequency || '').trim().toLowerCase();
  if (!text) return '—';
  if (text.startsWith('d')) return 'D';
  if (text.startsWith('m')) return 'M';
  if (text.startsWith('q')) return 'QT';
  if (text.startsWith('b') || text.startsWith('h') || text.includes('semi')) return 'BA';
  if (text.startsWith('a') || text.startsWith('y')) return 'A';
  return frequency.slice(0, 4).toUpperCase();
}

export function formatTarget(value, unit) {
  if (value === null || value === undefined || value === '') return '—';
  const cleanVal = Number.isFinite(Number(value)) ? String(Number(Number(value).toFixed(4))) : String(value);
  const cleanUnit = String(unit || '').trim();
  if (!cleanUnit) return cleanVal;
  if (cleanUnit.toLowerCase() === 'percent' || cleanUnit === '%') return `${cleanVal}%`;
  return `${cleanVal} ${cleanUnit}`;
}

export function bscStyle(category) {
  const key = String(category || '').trim().toLowerCase();
  if (key.includes('finan')) return { bg: '#FCE4D6', color: '#7C2D12' };
  if (key.includes('cust') || key.includes('stake')) return { bg: '#E2EFDA', color: '#14532D' };
  if (key.includes('intern') || key.includes('proc') || key.includes('oper')) return { bg: '#DDEBF7', color: '#1E3A5F' };
  if (key.includes('learn') || key.includes('growth') || key.includes('peop')) return { bg: '#FBE4EA', color: '#831843' };
  return { bg: '#EEF2F6', color: '#1E293B' };
}

export function computeRowSpans(rows) {
  const bscSpans = new Array(rows.length).fill(0);
  const kpaSpans = new Array(rows.length).fill(0);
  let i = 0;
  while (i < rows.length) {
    let j = i + 1;
    while (j < rows.length && rows[j].balance_scorecard === rows[i].balance_scorecard) j++;
    bscSpans[i] = j - i;
    i = j;
  }
  i = 0;
  while (i < rows.length) {
    let j = i + 1;
    while (
      j < rows.length
      && rows[j].balance_scorecard === rows[i].balance_scorecard
      && rows[j].kpa_code === rows[i].kpa_code
      && rows[j].plan_code === rows[i].plan_code
    ) j++;
    kpaSpans[i] = j - i;
    i = j;
  }
  return { bscSpans, kpaSpans };
}

export function statusLabel(status) {
  const map = {
    approved: 'Approved',
    submitted: 'In review',
    in_progress: 'In progress',
    needs_changes: 'Changes requested',
    assigned: 'Assigned',
    unassigned: 'Unassigned',
    replaced: 'Replaced',
  };
  return map[status] || status || 'Assigned';
}

export function buildScorecardHtml(data, logoUrl = '/cpstl-logo.png') {
  const {
    person, summary, rows, signatories, year, period_label: periodLabel, generated_at: generatedAt,
    extra_work: extraWork = [], extra_work_summary: extraSummary = null,
  } = data;
  const absLogo = logoUrl.startsWith('http') || logoUrl.startsWith('data:')
    ? logoUrl
    : (typeof window !== 'undefined' ? `${window.location.origin}${logoUrl}` : logoUrl);

  const tableBody = rows.length === 0
    ? `<tr><td colspan="11" class="empty-cell">No published KPIs, activities or tasks are assigned for ${escapeHtml(year)}.</td></tr>`
    : rows.map((row, index) => {
      const prev = index > 0 ? rows[index - 1] : null;
      const sameBsc = Boolean(prev && prev.balance_scorecard === row.balance_scorecard);
      const sameKpa = Boolean(prev && sameBsc && prev.kpa_code === row.kpa_code && prev.plan_code === row.plan_code);
      const bsc = bscStyle(row.balance_scorecard);
      const bscCell = `<td class="bsc-cell${sameBsc ? ' bsc-cont' : ''}" style="background:${bsc.bg};color:${bsc.color};">${escapeHtml(row.balance_scorecard)}</td>`;
      const kpaCell = `<td class="kpa-cell${sameKpa ? ' kpa-cont' : ''}">${sameKpa ? `<span class="cont-title">${escapeHtml(row.kpa_title)}</span>` : `<strong>${escapeHtml(row.kpa_title)}</strong>`}</td>`;
      const sourceDocCell = `<td class="doc-cell">${row.source_document ? escapeHtml(row.source_document) : '<span class="cont-meta">—</span>'}</td>`;
      const activitiesHtml = row.activities.map((act, idx) => `<li class="act-item">
          <div class="act-line"><strong>${idx + 1}.</strong> ${escapeHtml(act.title)}</div>
          <div class="act-badges">
            <span class="pill pill-weight">${fmtPct(act.within_kpi_pct)}</span>
            <span class="pill ${act.confirmed_progress >= 100 ? 'pill-ok' : act.confirmed_progress > 0 ? 'pill-mid' : 'pill-muted'}">Done: ${fmtPct(act.confirmed_progress)}</span>
          </div>
        </li>`).join('');

      return `<tr>
        ${bscCell}
        ${kpaCell}
        <td class="center ref-cell">${escapeHtml(row.ref)}</td>
        <td class="kpi-cell"><strong>${escapeHtml(row.kpi_title)}</strong><div class="sub-meta">${escapeHtml(row.kpi_code)} · ${escapeHtml(row.source_kind)}</div></td>
        <td class="center target-cell">—</td>
        ${sourceDocCell}
        <td class="act-cell"><ol class="act-list">${activitiesHtml}</ol></td>
        <td class="center freq-cell">${escapeHtml(frequencyCode(row.frequency))}</td>
        <td class="center weight-cell"><strong>${fmtPct(row.kpi_weight_pct)}</strong></td>
        <td class="center achieved-cell">
          <strong>${fmtPct(row.confirmed_progress)}</strong>
          <div class="sub-meta">Earned: ${fmtPct(row.achieved_contribution_pct)}</div>
        </td>
        <td class="center self-eval-cell">&nbsp;</td>
      </tr>`;
    }).join('');

  const sigCols = Math.max(1, Math.min(signatories.length, 4));
  const extraWorkHtml = extraWork.length === 0 ? '' : `
  <div class="extra-work-section">
    <div class="extra-work-heading">
      <span>Additional / Extra Work (Bonus Marks)</span>
      <small>Separate from 100% Planned KPI Total</small>
    </div>
    <table class="scorecard extra-work-table">
      <colgroup>
        <col style="width:6%" />
        <col style="width:35.5%" />
        <col style="width:17.5%" />
        <col style="width:10%" />
        <col style="width:11.5%" />
        <col style="width:10.5%" />
        <col style="width:9%" />
      </colgroup>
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
        ${extraWork.map(item => `<tr>
          <td class="center ref-cell"><strong>${escapeHtml(item.ref)}</strong></td>
          <td class="kpi-cell">
            <strong>${escapeHtml(item.title)}</strong>
            ${item.instructions ? `<div class="sub-meta">${escapeHtml(item.instructions)}</div>` : ''}
            ${item.due_date ? `<div class="sub-meta">Due: ${escapeHtml(item.due_date)}</div>` : ''}
          </td>
          <td class="doc-cell">
            <strong>${escapeHtml(item.assigned_by_name || '—')}</strong>
            ${item.assigned_by_epf ? `<div class="sub-meta">EPF ${escapeHtml(item.assigned_by_epf)}</div>` : ''}
          </td>
          <td class="center weight-cell"><strong>${fmtPct(item.weight)}</strong></td>
          <td class="center achieved-cell">
            <strong>${fmtPct(item.confirmed_progress)}</strong>
            <div class="sub-meta">Bonus: +${fmtPct(item.earned_bonus)}</div>
          </td>
          <td class="center freq-cell">
            <span class="pill ${item.confirmed_progress >= 100 ? 'pill-ok' : item.confirmed_progress > 0 ? 'pill-mid' : 'pill-muted'}">${escapeHtml(statusLabel(item.status))}</span>
          </td>
          <td class="center self-eval-cell">&nbsp;</td>
        </tr>`).join('')}
      </tbody>
      <tfoot>
        <tr class="total-row extra-total-row">
          <td colspan="3">
            EXTRA WORK BONUS SUMMARY: ${escapeHtml(extraSummary?.total_items ?? extraWork.length)} Additional Assignments (${escapeHtml(extraSummary?.approved_items ?? 0)} Approved)
            <span class="sub-total-note"> · Bonus marks do not alter the 100% Planned KPI Total</span>
          </td>
          <td class="center">${fmtPct(extraSummary?.total_weight ?? 0)}</td>
          <td class="center">${fmtPct(extraSummary?.weighted_completion_pct ?? 0)}<div class="sub-total-note">Bonus: +${fmtPct(extraSummary?.earned_bonus ?? 0)}</div></td>
          <td class="center">Bonus</td>
          <td class="center self-eval-total">&nbsp;</td>
        </tr>
      </tfoot>
    </table>
  </div>`;

  const signaturesHtml = signatories.map(sig => `
    <div class="sig-box">
      <div class="sig-role">${escapeHtml(sig.role_label)}</div>
      <div class="sig-space"></div>
      <div class="sig-line"></div>
      <div class="sig-name">${escapeHtml(sig.name)}</div>
      <div class="sig-meta">${sig.employee_number ? `EPF ${escapeHtml(sig.employee_number)} · ` : ''}${escapeHtml(sig.designation || '')}</div>
      ${sig.department ? `<div class="sig-dept">${escapeHtml(sig.department)}</div>` : ''}
      <div class="sig-date">Date: ______ / ______ / 20____</div>
    </div>
  `).join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>CPSTL KPI Scorecard - ${escapeHtml(person.name)} (${escapeHtml(year)})</title>
<style>
  @page { size: A4 landscape; margin: 9mm 10mm; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
  body { margin: 0; font-family: Arial, "Segoe UI", sans-serif; color: #13273d; font-size: 9.5pt; line-height: 1.35; background: #fff; }
  .sheet { width: 100%; }
  .header-grid { display: grid; grid-template-columns: 1.15fr 1.65fr 0.7fr; gap: 10px; align-items: stretch; border: 1.5px solid #13273d; border-radius: 4px; padding: 8px 12px; margin-bottom: 8px; background: #f8fafc; }
  .brand-col { display: flex; align-items: center; gap: 10px; }
  .brand-col img { width: 42px; height: 42px; object-fit: contain; }
  .brand-col h1 { margin: 0; font-size: 13pt; color: #13273d; letter-spacing: 0.02em; }
  .brand-col p { margin: 2px 0 0; font-size: 9.5pt; font-weight: 700; color: #be201a; }
  .info-col { display: grid; grid-template-columns: auto 1fr; gap: 2px 10px; align-content: center; border-left: 1px solid #cbd5e1; border-right: 1px solid #cbd5e1; padding: 0 12px; font-size: 9.5pt; }
  .info-col span.lbl { color: #475569; font-weight: 700; }
  .info-col strong { color: #0f172a; }
  .period-col { display: flex; flex-direction: column; justify-content: center; align-items: flex-end; text-align: right; }
  .period-col .period-badge { background: #13273d; color: #fff; font-weight: 700; font-size: 10pt; padding: 3px 10px; border-radius: 4px; }
  .period-col small { color: #64748b; margin-top: 4px; font-size: 8pt; }

  table.scorecard { width: 100%; border-collapse: collapse; table-layout: fixed; }
  table.scorecard thead { display: table-header-group; }
  table.scorecard tfoot { display: table-row-group; }
  table.scorecard th { background: #e2e8f0; color: #13273d; border: 1px solid #475569; padding: 6px 5px; font-size: 8.5pt; font-weight: 700; text-align: center; vertical-align: middle; }
  table.scorecard td { border: 1px solid #64748b; padding: 5px 6px; vertical-align: top; word-wrap: break-word; overflow-wrap: break-word; }
  table.scorecard tr { break-inside: avoid; }
  .center { text-align: center; }
  .bsc-cell { font-weight: 700; text-align: center; vertical-align: middle !important; font-size: 8.8pt; }
  .bsc-cont { border-top: 1px solid rgba(100, 116, 139, 0.25) !important; font-weight: 600; opacity: 0.78; font-size: 8pt; }
  .kpa-cell strong { display: block; font-size: 9pt; color: #0f172a; }
  .kpa-cont { border-top: 1px dashed #cbd5e1 !important; }
  .cont-title { display: block; font-size: 8.2pt; color: #64748b; }
  .cont-meta { font-size: 8pt; color: #64748b; }
  .doc-cell { font-size: 8.3pt; color: #1e293b; white-space: pre-line; }
  .kpi-cell strong { display: block; font-size: 8.5pt; color: #0f172a; white-space: pre-line; font-weight: 600; line-height: 1.38; }
  .sub-meta { font-size: 7.8pt; color: #475569; margin-top: 3px; }
  .target-cell { font-weight: 700; background: #f8fafc; vertical-align: middle !important; }
  .freq-cell, .weight-cell, .achieved-cell, .ref-cell, .self-eval-cell { vertical-align: middle !important; }
  .self-eval-cell { background: #ffffff; }
  .act-list { margin: 0; padding: 0; list-style: none; }
  .act-item { margin-bottom: 5px; padding-bottom: 4px; border-bottom: 1px dashed #e2e8f0; }
  .act-item:last-child { margin-bottom: 0; padding-bottom: 0; border-bottom: none; }
  .act-line { font-size: 8.7pt; color: #0f172a; }
  .act-badges { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 2px; }
  .pill { display: inline-block; font-size: 7.4pt; padding: 1px 5px; border-radius: 3px; font-weight: 600; }
  .pill-weight { background: #eef2ff; color: #3730a3; }
  .pill-ok { background: #dcfce7; color: #166534; }
  .pill-mid { background: #fef3c7; color: #92400e; }
  .pill-muted { background: #f1f5f9; color: #475569; }
  .child-list { margin: 3px 0 0 12px; padding: 0; font-size: 7.8pt; color: #334155; }
  .child-list li { margin-bottom: 1px; }
  .empty-cell { text-align: center; padding: 18px; color: #64748b; }

  .total-row td { background: #13273d !important; color: #ffffff !important; font-weight: 700; border-color: #13273d; font-size: 9.2pt; padding: 7px 6px; vertical-align: middle; }
  .total-row td.self-eval-total { background: #ffffff !important; color: #13273d !important; border: 1.5px solid #13273d !important; }
  .total-row .sub-total-note { color: #cbd5e1; font-weight: 400; font-size: 7.8pt; }

  .extra-work-section { margin-top: 10px; break-inside: avoid; }
  .extra-work-heading { display: flex; justify-content: space-between; align-items: center; gap: 8px; background: #fef3c7; color: #78350f; border: 1px solid #d97706; border-bottom: none; border-radius: 3px 3px 0 0; padding: 5px 8px; font-size: 8.5pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; }
  .extra-work-heading small { font-weight: 600; font-size: 7.6pt; text-transform: none; letter-spacing: 0; color: #92400e; }
  .extra-total-row td { background: #1e3a5f !important; border-color: #1e3a5f !important; }

  .legend { margin-top: 6px; font-size: 8.2pt; color: #334155; border: 1px solid #cbd5e1; background: #f8fafc; padding: 4px 8px; border-radius: 3px; display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; }

  .signatures-section { margin-top: 12px; break-inside: avoid; page-break-inside: avoid; }
  .signatures-heading { font-size: 8.5pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #13273d; margin-bottom: 6px; }
  .sig-grid { display: grid; grid-template-columns: repeat(${sigCols}, 1fr); gap: 10px; }
  .sig-box { border: 1px solid #94a3b8; border-radius: 4px; padding: 8px 10px; background: #fff; display: flex; flex-direction: column; }
  .sig-role { font-size: 8pt; font-weight: 700; color: #be201a; text-transform: uppercase; letter-spacing: 0.03em; }
  .sig-space { height: 42px; }
  .sig-line { border-top: 1px dotted #334155; margin-bottom: 5px; }
  .sig-name { font-size: 9pt; font-weight: 700; color: #0f172a; }
  .sig-meta { font-size: 8pt; color: #334155; margin-top: 1px; }
  .sig-dept { font-size: 7.6pt; color: #64748b; }
  .sig-date { font-size: 8pt; color: #334155; margin-top: 6px; }
</style>
</head>
<body>
<div class="sheet">
  <div class="header-grid">
    <div class="brand-col">
      <img src="${escapeHtml(absLogo)}" alt="CPSTL Logo" />
      <div>
        <h1>CPSTL</h1>
        <p>KPIs of ${escapeHtml(person.department_name)} - ${escapeHtml(year)}</p>
      </div>
    </div>
    <div class="info-col">
      <span class="lbl">Name:</span><strong>${escapeHtml(person.name)}</strong>
      <span class="lbl">EPF / Role:</span><strong>${escapeHtml(person.employee_number || '—')} · ${escapeHtml(person.responsibility_title || person.designation || '—')}</strong>
      <span class="lbl">Grade:</span><strong>${escapeHtml(person.grade || '—')}</strong>
    </div>
    <div class="period-col">
      <span class="period-badge">${escapeHtml(periodLabel)}</span>
      <small>Generated: ${escapeHtml(generatedAt)}</small>
    </div>
  </div>

  <table class="scorecard">
    <colgroup>
      <col style="width:7%" />
      <col style="width:11%" />
      <col style="width:2.8%" />
      <col style="width:14.5%" />
      <col style="width:5%" />
      <col style="width:14%" />
      <col style="width:24.2%" />
      <col style="width:3.5%" />
      <col style="width:5.5%" />
      <col style="width:6%" />
      <col style="width:6.5%" />
    </colgroup>
    <thead>
      <tr>
        <th>Balance Scorecard</th>
        <th>Key Performance Area (KPA / KRA)</th>
        <th>Ref</th>
        <th>KPI Measures / Key Result Indicators (KRI)</th>
        <th>Target for ${escapeHtml(year)}</th>
        <th>Source Document for Evaluation</th>
        <th>Key Activities</th>
        <th>Freq</th>
        <th>KPI Measures</th>
        <th>Achieved %</th>
        <th>Self Evaluation</th>
      </tr>
    </thead>
    <tbody>
      ${tableBody}
    </tbody>
    <tfoot>
      <tr class="total-row">
        <td colspan="8">
          TOTAL SUMMARY: ${escapeHtml(summary.total_kpas)} KPAs · ${escapeHtml(summary.total_kpis)} KPIs · ${escapeHtml(summary.total_items)} Activities/Tasks (${escapeHtml(summary.approved_items)} Approved)
          <span class="sub-total-note"> · Reported Progress: ${fmtPct(summary.overall_reported_pct)}</span>
        </td>
        <td class="center">${fmtPct(summary.total_weight_pct)}</td>
        <td class="center">${fmtPct(summary.overall_confirmed_pct)}</td>
        <td class="center self-eval-total">&nbsp;</td>
      </tr>
    </tfoot>
  </table>

  ${extraWorkHtml}

  <div class="legend">
    <span><strong>Monitoring Frequency:</strong> D - Daily | M - Monthly | QT - Quarterly | BA - Bi-Annually | A - Annually</span>
    <span>Confirmed % reflects reviewer-approved work only.</span>
  </div>

  <div class="signatures-section">
    <div class="signatures-heading">Sign-Off &amp; Approval Chain (Dynamic Reporting Hierarchy)</div>
    <div class="sig-grid">
      ${signaturesHtml}
    </div>
  </div>
</div>
</body>
</html>`;
}
