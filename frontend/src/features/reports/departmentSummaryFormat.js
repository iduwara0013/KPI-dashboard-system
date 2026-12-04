const esc = value => String(value ?? '')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#39;');

const csvCell = value => {
  let text = String(value ?? '');
  if (/^\s*[=+@-]|^[\t\r\n]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
};

const roleLabel = role => role === 'hof' ? 'Head of Function' : role === 'manager' ? 'Manager' : 'Employee';
const fmtPct = value => value === null || value === undefined ? '—' : `${Number(Number(value).toFixed(2))}%`;

export function buildDepartmentCsv(summary, snapshotMeta = null) {
  const header = [
    'EPF Number',
    'Name',
    'Designation',
    'Grade',
    'Role',
    'Responsibilities',
    'Confirmed Completion (%)',
    'Timeliness Score (%)',
    'Deduction Count',
    'Total Deductions (%)',
    'Monthly KPI Approved',
    'Monthly KPI Submissions',
    'Department',
    'Year',
    'Appraisal Period',
  ];
  const periodText = snapshotMeta ? `${snapshotMeta.period_code} — ${snapshotMeta.period_label} (Frozen ${String(snapshotMeta.frozen_at || '').slice(0, 10)})` : 'Live Summary';
  const rows = (summary.people || []).map(person => [
    person.employee_number || '',
    person.name || '',
    person.designation || '',
    person.grade || '',
    roleLabel(person.responsibility),
    person.responsibility_count ?? 0,
    person.confirmed_completion ?? '',
    person.timeliness_score ?? '',
    person.deduction_count ?? 0,
    person.deduction_total_pct ?? 0,
    person.monthly_approved ?? 0,
    person.monthly_submissions ?? 0,
    summary.department?.name || '',
    summary.year || '',
    periodText,
  ]);
  return '\uFEFF' + [header, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n');
}

export function buildDepartmentSummaryHtml(summary, logoUrl = '/cpstl-logo.png', snapshotMeta = null) {
  const dept = summary.department || {};
  const totals = summary.totals || {};
  const people = summary.people || [];
  const periodBadge = snapshotMeta
    ? `FROZEN SNAPSHOT · ${snapshotMeta.period_label} (Frozen ${String(snapshotMeta.frozen_at || '').slice(0, 16)} by ${snapshotMeta.frozen_by_name || 'Authorized Officer'})`
    : `LIVE SUMMARY · Generated ${summary.generated_at || ''}`;

  const rowsHtml = people.map((person, index) => `
    <tr>
      <td class="c-num">${index + 1}</td>
      <td class="c-epf">${esc(person.employee_number || '—')}</td>
      <td class="c-name"><strong>${esc(person.name)}</strong></td>
      <td>${esc(person.designation || '—')}</td>
      <td class="c-center">${esc(person.grade || '—')}</td>
      <td class="c-center">${esc(roleLabel(person.responsibility))}</td>
      <td class="c-center">${esc(person.responsibility_count ?? 0)}</td>
      <td class="c-num"><strong>${esc(fmtPct(person.confirmed_completion))}</strong></td>
      <td class="c-num">${esc(fmtPct(person.timeliness_score))}</td>
      <td class="c-num">${Number(person.deduction_total_pct || 0) > 0 ? `-${Number(person.deduction_total_pct)}% (${Number(person.deduction_count || 0)})` : '0%'}</td>
      <td class="c-center">${esc(person.monthly_approved ?? 0)} / ${esc(person.monthly_submissions ?? 0)}</td>
    </tr>
  `).join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>CPSTL Department Performance Summary — ${esc(dept.name)} (${esc(summary.year)})</title>
<style>
  @page { size: A4 landscape; margin: 10mm; }
  * { box-sizing: border-box; }
  body { font-family: 'Segoe UI', Arial, sans-serif; color: #0f172a; margin: 0; font-size: 9pt; }
  .header { display: flex; align-items: center; justify-content: space-between; border-bottom: 2.5px solid #c5120c; padding-bottom: 8px; margin-bottom: 10px; }
  .header-left { display: flex; align-items: center; gap: 10px; }
  .header-left img { width: 42px; height: 42px; object-fit: contain; }
  .header h1 { margin: 0; font-size: 13pt; color: #0f172a; }
  .header p { margin: 2px 0 0; font-size: 8.5pt; color: #475569; }
  .badge { background: ${snapshotMeta ? '#fef2f2' : '#f1f5f9'}; color: ${snapshotMeta ? '#991b1b' : '#334155'}; border: 1px solid ${snapshotMeta ? '#fecaca' : '#cbd5e1'}; padding: 4px 9px; border-radius: 6px; font-size: 8pt; font-weight: 600; }
  .meta-bar { display: flex; gap: 18px; flex-wrap: wrap; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 6px; padding: 7px 10px; margin-bottom: 10px; font-size: 8.5pt; }
  .meta-bar span strong { color: #0f172a; }
  table { width: 100%; border-collapse: collapse; font-size: 8.3pt; }
  thead { display: table-header-group; }
  tr { break-inside: avoid; }
  th { background: #1e293b; color: #fff; text-align: left; padding: 6px 6px; border: 1px solid #334155; font-weight: 600; }
  td { padding: 5px 6px; border: 1px solid #cbd5e1; vertical-align: middle; }
  tbody tr:nth-child(even) { background: #f8fafc; }
  tfoot td { background: #e2e8f0; font-weight: 700; border-top: 2px solid #475569; }
  .c-num { text-align: right; white-space: nowrap; }
  .c-center { text-align: center; }
  .c-epf { white-space: nowrap; font-family: Consolas, monospace; }
  .c-name { min-width: 140px; }
  .note-box { margin-top: 8px; padding: 7px 10px; border: 1px solid #cbd5e1; background: #fffbeb; border-radius: 6px; font-size: 8.5pt; }
  .signatures { display: grid; grid-template-columns: repeat(2, 1fr); gap: 24px; margin-top: 18px; break-inside: avoid; }
  .sig-box { border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px 12px; }
  .sig-role { font-size: 7.5pt; font-weight: 700; text-transform: uppercase; color: #64748b; }
  .sig-name { font-size: 9.5pt; font-weight: 700; margin-top: 3px; }
  .sig-line { margin-top: 26px; border-top: 1px dashed #64748b; padding-top: 4px; display: flex; justify-content: space-between; font-size: 7.8pt; color: #475569; }
</style>
</head>
<body>
  <header class="header">
    <div class="header-left">
      <img src="${esc(logoUrl)}" alt="CPSTL Logo" />
      <div>
        <h1>CEYLON PETROLEUM STORAGE TERMINALS LIMITED</h1>
        <p>Department Performance Summary &amp; Appraisal Register — ${esc(dept.name)} (${esc(dept.code || '')}) · ${esc(summary.year)}</p>
      </div>
    </div>
    <div class="badge">${esc(periodBadge)}</div>
  </header>
  <div class="meta-bar">
    <span>Head of Function: <strong>${esc(dept.hof_name || 'Not assigned')}</strong>${dept.hof_epf ? ` (EPF ${esc(dept.hof_epf)})` : ''}</span>
    <span>Total Staff: <strong>${esc(totals.total_people ?? people.length)}</strong></span>
    <span>Staff with Assigned Work: <strong>${esc(totals.people_with_work ?? 0)}</strong></span>
    <span>Department Average Confirmed Score: <strong>${esc(fmtPct(totals.average_confirmed_pct))}</strong></span>
    <span>Total Supervisor Deductions: <strong>${esc(totals.total_deductions ?? 0)}</strong></span>
  </div>
  <table>
    <thead>
      <tr>
        <th class="c-num">#</th>
        <th>EPF</th>
        <th>Employee Name</th>
        <th>Designation</th>
        <th class="c-center">Grade</th>
        <th class="c-center">Role</th>
        <th class="c-center">Items</th>
        <th class="c-num">Confirmed %</th>
        <th class="c-num">Timeliness %</th>
        <th class="c-num">Deductions</th>
        <th class="c-center">Monthly KPIs</th>
      </tr>
    </thead>
    <tbody>${rowsHtml || '<tr><td colspan="11" class="c-center">No staff records available.</td></tr>'}</tbody>
    <tfoot>
      <tr>
        <td colspan="7">Department Summary (${esc(totals.people_with_work ?? 0)} of ${esc(totals.total_people ?? people.length)} staff scored)</td>
        <td class="c-num">${esc(fmtPct(totals.average_confirmed_pct))}</td>
        <td class="c-num">—</td>
        <td class="c-num">${esc(totals.total_deductions ?? 0)} record(s)</td>
        <td class="c-center">—</td>
      </tr>
    </tfoot>
  </table>
  ${snapshotMeta?.note ? `<div class="note-box"><strong>Appraisal Freeze Note:</strong> ${esc(snapshotMeta.note)}</div>` : ''}
  <section class="signatures">
    <div class="sig-box">
      <div class="sig-role">Certified by (Head of Function)</div>
      <div class="sig-name">${esc(dept.hof_name || 'Head of Function')}</div>
      <div class="sig-line"><span>Signature</span><span>Date: ____ / ____ / ________</span></div>
    </div>
    <div class="sig-box">
      <div class="sig-role">Reviewed / Approved by (Managing Director)</div>
      <div class="sig-name">${esc(summary.md?.name || 'Managing Director')}</div>
      <div class="sig-line"><span>Signature</span><span>Date: ____ / ____ / ________</span></div>
    </div>
  </section>
</body>
</html>`;
}
