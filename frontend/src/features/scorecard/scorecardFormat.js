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

export function scorecardRowKey(row) {
  return `${row.plan_code}-${row.kpi_code}-${row.ref}`;
}

export function buildScorecardHtml(data, logoUrl = '/cpstl-logo.png', selfEvaluations = null, appraisal = null) {
  const {
    person, summary, rows, signatories, year, period_label: periodLabel, generated_at: generatedAt,
    extra_work: extraWork = [], extra_work_summary: extraSummary = null,
  } = data;
  const absLogo = logoUrl.startsWith('http') || logoUrl.startsWith('data:')
    ? logoUrl
    : (typeof window !== 'undefined' ? `${window.location.origin}${logoUrl}` : logoUrl);

  let selfEvalTotal = 0;
  let hasAnySelfEval = false;

  const tableBody = rows.length === 0
    ? `<tr><td colspan="10" class="empty-cell">No published KPIs, activities or tasks are assigned for ${escapeHtml(year)}.</td></tr>`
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

      const rawSelf = selfEvaluations?.rows?.[scorecardRowKey(row)];
      const hasSelf = rawSelf !== '' && rawSelf !== null && rawSelf !== undefined && Number.isFinite(Number(rawSelf));
      if (hasSelf) {
        selfEvalTotal += Number(rawSelf);
        hasAnySelfEval = true;
      }
      const selfCellHtml = hasSelf ? `<strong>${fmtPct(Number(rawSelf))}</strong>` : '&nbsp;';

      return `<tr>
        ${bscCell}
        ${kpaCell}
        <td class="center ref-cell">${escapeHtml(row.ref)}</td>
        <td class="kpi-cell"><strong>${escapeHtml(row.kpi_title)}</strong><div class="sub-meta">${escapeHtml(row.kpi_code)} · ${escapeHtml(row.source_kind)}</div></td>
        <td class="center target-cell">—</td>
        ${sourceDocCell}
        <td class="act-cell"><ol class="act-list">${activitiesHtml}</ol></td>
        <td class="center weight-cell"><strong>${fmtPct(row.kpi_weight_pct)}</strong></td>
        <td class="center self-eval-cell">${selfCellHtml}</td>
        <td class="center self-eval-cell">&nbsp;</td>
      </tr>`;
    }).join('');

  let extraSelfTotal = 0;
  let hasAnyExtraSelf = false;
  const extraRowsHtml = extraWork.map(item => {
    const rawExtraSelf = selfEvaluations?.extra?.[item.ref];
    const hasExtraSelf = rawExtraSelf !== '' && rawExtraSelf !== null && rawExtraSelf !== undefined && Number.isFinite(Number(rawExtraSelf));
    if (hasExtraSelf) {
      extraSelfTotal += Number(rawExtraSelf);
      hasAnyExtraSelf = true;
    }
    return `<tr>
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
          <td class="center self-eval-cell">${hasExtraSelf ? `<strong>${fmtPct(Number(rawExtraSelf))}</strong>` : '&nbsp;'}</td>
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
        ${extraRowsHtml}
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
          <td class="center self-eval-total">${hasAnyExtraSelf ? fmtPct(extraSelfTotal) : '&nbsp;'}</td>
        </tr>
      </tfoot>
    </table>
  </div>`;

  const signaturesHtml = signatories.map(sig => {
    const isMdSig = String(sig.role_label || '').toLowerCase().includes('managing director');
    const epfPrefix = !isMdSig && sig.employee_number ? `EPF ${escapeHtml(sig.employee_number)} · ` : '';
    return `
    <div class="sig-box">
      <div class="sig-role">${escapeHtml(sig.role_label)}</div>
      <div class="sig-space"></div>
      <div class="sig-line"></div>
      <div class="sig-name">${escapeHtml(sig.name)}</div>
      <div class="sig-meta">${epfPrefix}${escapeHtml(sig.designation || '')}</div>
      ${!isMdSig && sig.department ? `<div class="sig-dept">${escapeHtml(sig.department)}</div>` : ''}
      <div class="sig-date">Date: ______ / ______ / 20____</div>
    </div>
  `;
  }).join('');

  const immediateSupervisor = (signatories || []).find((_, idx) => idx > 0) || null;
  const appCompMap = {};
  for (const c of appraisal?.competencies || []) {
    appCompMap[String(c.no)] = c;
  }
  const compVal = (no, key) => {
    const v = appCompMap[no]?.[key];
    return v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) ? String(Number(Number(v).toFixed(2))) : '&nbsp;';
  };
  const compSelfTotalHtml = appraisal?.competency_self_total !== null && appraisal?.competency_self_total !== undefined
    ? `<strong>${Number(Number(appraisal.competency_self_total).toFixed(2))}</strong>` : '&nbsp;';
  const compSupTotalHtml = appraisal?.competency_supervisor_total !== null && appraisal?.competency_supervisor_total !== undefined
    ? `<strong>${Number(Number(appraisal.competency_supervisor_total).toFixed(2))}</strong>` : '&nbsp;';
  const kpiSelfWeightedHtml = hasAnySelfEval
    ? `<strong>${fmtPct(selfEvalTotal * 0.7)}</strong>`
    : (appraisal?.kpi_self_total !== null && appraisal?.kpi_self_total !== undefined ? `<strong>${fmtPct(Number(appraisal.kpi_self_total) * 0.7)}</strong>` : '&nbsp;');
  const finalSelfWeightedHtml = appraisal?.final_self_score !== null && appraisal?.final_self_score !== undefined
    ? `<strong>${fmtPct(appraisal.final_self_score)}</strong>` : '&nbsp;';
  const finalSupWeightedHtml = appraisal?.final_supervisor_score !== null && appraisal?.final_supervisor_score !== undefined
    ? `<strong>${fmtPct(appraisal.final_supervisor_score)}</strong>` : '&nbsp;';
  const kpiSupWeightedHtml = appraisal?.kpi_supervisor_total !== null && appraisal?.kpi_supervisor_total !== undefined
    ? `<strong>${fmtPct(Number(appraisal.kpi_supervisor_total) * 0.7)}</strong>` : '&nbsp;';
  const trEmpHtml = appraisal?.training_employee ? escapeHtml(appraisal.training_employee) : '&nbsp;';
  const trSupHtml = appraisal?.training_supervisor ? escapeHtml(appraisal.training_supervisor) : '&nbsp;';
  const xfEmpHtml = appraisal?.transfer_employee ? escapeHtml(appraisal.transfer_employee) : '&nbsp;';
  const xfSupHtml = appraisal?.transfer_supervisor ? escapeHtml(appraisal.transfer_supervisor) : '&nbsp;';
  const ackCommentHtml = appraisal?.appraisee_comment ? `<div class="app-comment-text">${escapeHtml(appraisal.appraisee_comment)}</div>` : '<div class="app-ack-space"></div>';
  const agreedLabel = appraisal?.appraisee_agreed === 'agreed'
    ? '<strong>Agreed</strong> / <s>Disagreed</s>'
    : appraisal?.appraisee_agreed === 'disagreed'
      ? '<s>Agreed</s> / <strong>Disagreed</strong>'
      : '<strong>Agreed / Disagreed</strong>';

  const appraisalHtml = `
<div class="appraisal-page">
  <div class="app-top-bar">
    <div class="app-brand">
      <img src="${escapeHtml(absLogo)}" alt="CPSTL Logo" />
      <div class="app-brand-name">Ceylon Petroleum Storage<br />Terminals Limited</div>
    </div>
    <div class="app-title-block">
      <div class="app-title">PERFORMANCE APPRAISAL ${escapeHtml(year)}</div>
      <div class="app-subtitle">Appraisal Part – I</div>
    </div>
    <div class="app-top-right">
      <div class="app-top-sinhala">(ඇමුණුම : 02)</div>
      <div class="app-annex-box">Annexure 9 (Option I)</div>
    </div>
  </div>

  <table class="app-table app-info-table">
    <colgroup>
      <col style="width:50%" />
      <col style="width:50%" />
    </colgroup>
    <tbody>
      <tr>
        <td><strong>Name:</strong> ${escapeHtml(person.name || '')}</td>
        <td><strong>EPF No:</strong> ${escapeHtml(person.employee_number || '')}</td>
      </tr>
      <tr>
        <td><strong>Date Join:</strong></td>
        <td><strong>Designation:</strong> ${escapeHtml(person.responsibility_title || person.designation || '')}</td>
      </tr>
      <tr>
        <td><strong>Grade:</strong> ${escapeHtml(person.grade || '')}</td>
        <td><strong>Type of Employment:</strong></td>
      </tr>
      <tr>
        <td><strong>Function &amp; Location:</strong></td>
        <td><strong>Department/ Unit:</strong> ${escapeHtml(person.department_name || '')}</td>
      </tr>
      <tr>
        <td><strong>Name of Immediate Supervisor:</strong> ${escapeHtml(immediateSupervisor?.name || '')}</td>
        <td><strong>Designation &amp; Grade:</strong> ${escapeHtml(immediateSupervisor?.designation || '')}</td>
      </tr>
    </tbody>
  </table>

  <div class="app-rating-strip">
    <div class="app-rating-intro"><strong>The following ratings must be used for overall ratings:</strong></div>
    <div class="app-rating-grid">
      <span><strong>3. Outstanding (A)</strong> – Performance is consistently superior</span>
      <span><strong>2. Excellent (B)</strong> – Performance is routinely above job requirements</span>
      <span><strong>1. Good (C)</strong> – Performance is regularly competent and dependable</span>
    </div>
  </div>

  <div class="app-comp-note">
    The Immediate Supervisor will pick 6 relevant Competencies which are essential to the employee to carry out his/her job role effectively and mark with 1-5 as per above and the Total Marks will be 30 for the Competencies below.
  </div>

  <table class="app-table app-comp-table">
    <colgroup>
      <col style="width:4.5%" />
      <col style="width:73.5%" />
      <col style="width:11%" />
      <col style="width:11%" />
    </colgroup>
    <thead>
      <tr>
        <th rowspan="2">No</th>
        <th rowspan="2">COMPETENCIES</th>
        <th>Self<br />Evaluation</th>
        <th>Supervisor<br />Evaluation</th>
      </tr>
      <tr>
        <th colspan="2" class="app-rating-subhead">Rating (1-5) x 6 Competencies</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td class="app-num">01.</td>
        <td><strong>PLANNING AND ORGANIZING</strong> – Good at planning and organizing tasks, effectively prioritizing work, and managing others' time to consistently meet deadlines.</td>
        <td class="app-blank">${compVal('01', 'self_rating')}</td>
        <td class="app-blank">${compVal('01', 'supervisor_rating')}</td>
      </tr>
      <tr>
        <td class="app-num">02.</td>
        <td><strong>COMMUNICATION / LISTENING / UNDERSTANDABILITY</strong> - Expresses ideas verbally and in writing clearly and firmly to persuade/convince others by explaining/listening to other people's ideas attentively.</td>
        <td class="app-blank">${compVal('02', 'self_rating')}</td>
        <td class="app-blank">${compVal('02', 'supervisor_rating')}</td>
      </tr>
      <tr>
        <td class="app-num">03.</td>
        <td><strong>TEAM WORK &amp; ATTITUDE</strong> - Team up and promote mutual trust and pull together towards a set of shared goals &amp; objectives while being flexible and adaptable.</td>
        <td class="app-blank">${compVal('03', 'self_rating')}</td>
        <td class="app-blank">${compVal('03', 'supervisor_rating')}</td>
      </tr>
      <tr>
        <td class="app-num">04.</td>
        <td><strong>ACCURACY &amp; TIMELY MANNER</strong> - Completes the tasks within the given deadlines for the agreed time frames, and can always rely on the information provided with accuracy.</td>
        <td class="app-blank">${compVal('04', 'self_rating')}</td>
        <td class="app-blank">${compVal('04', 'supervisor_rating')}</td>
      </tr>
      <tr>
        <td class="app-num">05.</td>
        <td><strong>SELF-MOTIVATION</strong> - A self-starter to works energetically and enthusiastically. Ready to face new situations with confidence, even in the face of frustration. Demonstrates a commitment and willingness to take up additional responsibilities.</td>
        <td class="app-blank">${compVal('05', 'self_rating')}</td>
        <td class="app-blank">${compVal('05', 'supervisor_rating')}</td>
      </tr>
      <tr>
        <td class="app-num">06.</td>
        <td><strong>PROBLEM SOLVING &amp; DECISION MAKING</strong> – Finding ways to succeed with innovative solutions that improve the organizational systems and procedures, and make effective and appropriate decisions on time.</td>
        <td class="app-blank">${compVal('06', 'self_rating')}</td>
        <td class="app-blank">${compVal('06', 'supervisor_rating')}</td>
      </tr>
      <tr class="app-comp-total">
        <td colspan="2"><strong>MARKS - 5 MARKS X 6 COMPETENCIES = TOTAL 30</strong></td>
        <td class="app-blank">${compSelfTotalHtml}</td>
        <td class="app-blank">${compSupTotalHtml}</td>
      </tr>
    </tbody>
  </table>
</div>

<div class="appraisal-page">
  <div class="app-final-banner" style="margin-top:0;">Final Evaluation</div>

  <table class="app-table app-final-table">
    <colgroup>
      <col style="width:43%" />
      <col style="width:17%" />
      <col style="width:18%" />
      <col style="width:22%" />
    </colgroup>
    <thead>
      <tr>
        <th>&nbsp;</th>
        <th>Total Score</th>
        <th>Self-Evaluation</th>
        <th>Supervisor Evaluation</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td>Total Score for KPI's</td>
        <td class="app-center app-total-score-cell">&nbsp;</td>
        <td class="app-center">${kpiSelfWeightedHtml}</td>
        <td class="app-center">${kpiSupWeightedHtml}</td>
      </tr>
      <tr>
        <td>Total Score for Competencies</td>
        <td class="app-center app-total-score-cell">&nbsp;</td>
        <td class="app-center">${compSelfTotalHtml}</td>
        <td class="app-center">${compSupTotalHtml}</td>
      </tr>
      <tr class="app-bold-row">
        <td><strong>Total Achieved Score</strong></td>
        <td class="app-center app-total-score-cell">&nbsp;</td>
        <td class="app-center">${finalSelfWeightedHtml}</td>
        <td class="app-center">${finalSupWeightedHtml}</td>
      </tr>
      <tr>
        <td rowspan="3" class="app-center"><strong>Overall Performance Scale</strong></td>
        <td class="app-center">81%-100%</td>
        <td rowspan="3" class="app-center"><strong>Final Category</strong></td>
        <td class="app-center">Outstanding (A)</td>
      </tr>
      <tr>
        <td class="app-center">66%- 80%</td>
        <td class="app-center">Excellent (B)</td>
      </tr>
      <tr>
        <td class="app-center">65% &amp; Below</td>
        <td class="app-center">Good (C)</td>
      </tr>
    </tbody>
  </table>

  <div class="app-two-col">
    <div>
      <div class="app-section-heading">Required Training &amp; Development Needs</div>
      <table class="app-table app-box-table">
        <colgroup>
          <col style="width:44%" />
          <col style="width:56%" />
        </colgroup>
        <thead>
          <tr>
            <th>Appraisee request (Employee)</th>
            <th>Appraiser requests &amp; recommendations (Immediate Supervisor)</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td class="app-write-box">${trEmpHtml}</td>
            <td class="app-write-box">${trSupHtml}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <div>
      <div class="app-section-heading">Transfers - If applicable only</div>
      <table class="app-table app-box-table">
        <colgroup>
          <col style="width:40%" />
          <col style="width:60%" />
        </colgroup>
        <thead>
          <tr>
            <th>Appraisee request</th>
            <th>Appraiser request &amp; justification</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td class="app-write-box">${xfEmpHtml}</td>
            <td class="app-write-box">${xfSupHtml}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>

  <div class="app-section-heading">Comments of the Appraisee and the acknowledgement</div>
  ${ackCommentHtml}
  <div class="app-ack-dots"></div>
  <div class="app-ack-row">
    <span>${agreedLabel}</span>
    <span><strong>Signature of Appraisee &amp; Date</strong></span>
  </div>

  <table class="app-table app-approval-table">
    <colgroup>
      <col style="width:24%" />
      <col style="width:28%" />
      <col style="width:18%" />
      <col style="width:17%" />
      <col style="width:13%" />
    </colgroup>
    <thead>
      <tr>
        <th>Recommendation/ Approval</th>
        <th>Comments</th>
        <th>Name</th>
        <th>Signature</th>
        <th>Date</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td><strong>Immediate Supervisor – (Appraiser)</strong></td>
        <td>&nbsp;</td>
        <td>&nbsp;</td>
        <td>&nbsp;</td>
        <td>&nbsp;</td>
      </tr>
      <tr>
        <td><strong>Head of the Function – (Reviewer)</strong></td>
        <td>&nbsp;</td>
        <td>&nbsp;</td>
        <td>&nbsp;</td>
        <td>&nbsp;</td>
      </tr>
      <tr>
        <td><strong>CSO – (Approver)</strong></td>
        <td>&nbsp;</td>
        <td>&nbsp;</td>
        <td>&nbsp;</td>
        <td>&nbsp;</td>
      </tr>
    </tbody>
  </table>
</div>

<div class="appraisal-page">
  <div class="app-hr-heading" style="margin-top:0;">
    <span><strong>To be completed by HR before the evaluation</strong></span>
    <span><strong>Leave Record as at ....................................................</strong></span>
  </div>

  <table class="app-table app-leave-table">
    <colgroup>
      <col style="width:14%" />
      <col style="width:9.5%" />
      <col style="width:9.5%" />
      <col style="width:10%" />
      <col style="width:14.25%" />
      <col style="width:14.25%" />
      <col style="width:14.25%" />
      <col style="width:14.25%" />
    </colgroup>
    <thead>
      <tr>
        <th>Leave Types</th>
        <th>Annual</th>
        <th>Casual</th>
        <th>Medical</th>
        <th colspan="4">Any Other</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td>Entitlement</td>
        <td>&nbsp;</td>
        <td>&nbsp;</td>
        <td>&nbsp;</td>
        <td>&nbsp;</td>
        <td>&nbsp;</td>
        <td>&nbsp;</td>
        <td>&nbsp;</td>
      </tr>
      <tr>
        <td>Utilization</td>
        <td>&nbsp;</td>
        <td>&nbsp;</td>
        <td>&nbsp;</td>
        <td>&nbsp;</td>
        <td>&nbsp;</td>
        <td>&nbsp;</td>
        <td>&nbsp;</td>
      </tr>
      <tr>
        <td><strong>Balance</strong></td>
        <td>&nbsp;</td>
        <td>&nbsp;</td>
        <td>&nbsp;</td>
        <td>&nbsp;</td>
        <td>&nbsp;</td>
        <td>&nbsp;</td>
        <td>&nbsp;</td>
      </tr>
    </tbody>
  </table>

  <table class="app-table app-remarks-table">
    <colgroup>
      <col style="width:54%" />
      <col style="width:23%" />
      <col style="width:23%" />
    </colgroup>
    <thead>
      <tr>
        <th>Special Remarks</th>
        <th>HR Feedback given by</th>
        <th>Remarks</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td>No of unauthorised absenteeism as a ....................%</td>
        <td>&nbsp;</td>
        <td>&nbsp;</td>
      </tr>
      <tr>
        <td>Training &amp; Development Participation as a ....................%</td>
        <td>&nbsp;</td>
        <td>&nbsp;</td>
      </tr>
      <tr>
        <td>Participation in the Health Camp - Yes/No</td>
        <td>&nbsp;</td>
        <td>&nbsp;</td>
      </tr>
      <tr>
        <td>No of Warning Letters issued ............................</td>
        <td>&nbsp;</td>
        <td>&nbsp;</td>
      </tr>
      <tr>
        <td>Any special remarks on employment status ...................................................</td>
        <td>&nbsp;</td>
        <td>&nbsp;</td>
      </tr>
      <tr>
        <td>Achievement of Extra Curricular Activities ..................................................</td>
        <td>&nbsp;</td>
        <td>&nbsp;</td>
      </tr>
      <tr>
        <td class="app-quarter-cell">
          <div>Previous years'/Quarter Performance</div>
          <div class="app-quarter-line">Previous Year Q1 ........... Q2 ........... Q3 ........... Q4 .................</div>
          <div class="app-quarter-line">Current Year Q1 ................. Q2 ................. Q3 .................</div>
        </td>
        <td>&nbsp;</td>
        <td>&nbsp;</td>
      </tr>
    </tbody>
  </table>
</div>`;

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
  table.scorecard td { border: 1px solid #64748b; padding: 7px 6px; vertical-align: middle; word-wrap: break-word; overflow-wrap: break-word; }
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

  /* ── Appended Performance Appraisal Part - I (Annexure 9 Option I - Landscape) ── */
  .appraisal-page {
    break-before: page;
    page-break-before: always;
    font-family: "Times New Roman", Times, Georgia, serif;
    color: #000000;
    font-size: 9.2pt;
    line-height: 1.26;
    width: 100%;
  }
  .app-top-bar { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 10px; margin-bottom: 6px; }
  .app-brand { display: flex; align-items: center; gap: 8px; }
  .app-brand img { width: 38px; height: 38px; object-fit: contain; }
  .app-brand-name { font-family: Arial, sans-serif; font-size: 9.5pt; font-weight: 600; color: #222; line-height: 1.2; }
  .app-title-block { text-align: center; }
  .app-title { font-size: 12pt; font-weight: 700; letter-spacing: 0.02em; }
  .app-subtitle { font-size: 9.5pt; font-weight: 700; }
  .app-top-right { display: flex; flex-direction: column; align-items: flex-end; gap: 2px; }
  .app-top-sinhala { font-size: 8.8pt; font-family: "Nirmala UI", "Iskoola Pota", Arial, sans-serif; }
  .app-annex-box { border: 1px solid #000; padding: 3px 14px; font-weight: 700; font-size: 9pt; }

  table.app-table { width: 100%; border-collapse: collapse; table-layout: fixed; }
  table.app-table th, table.app-table td { border: 1px solid #000; padding: 3.5px 6px; vertical-align: middle; word-wrap: break-word; overflow-wrap: break-word; }
  table.app-table th { font-weight: 700; text-align: center; background: #ffffff; color: #000; }
  .app-info-table td { font-size: 8.8pt; padding: 2.5px 6px; }

  .app-rating-strip { margin: 5px 0 3px; font-size: 8.5pt; }
  .app-rating-intro { margin-bottom: 2px; }
  .app-rating-grid { display: flex; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
  .app-comp-note { font-size: 8.4pt; font-weight: 700; font-style: italic; text-align: center; margin: 4px 0 5px; line-height: 1.22; }

  .app-comp-table th { background: #eef1f5; font-size: 8.8pt; padding: 3.5px 5px; }
  .app-comp-table .app-rating-subhead { background: #ffffff; font-size: 8.2pt; }
  .app-comp-table td { font-size: 8.6pt; padding: 4px 6px; vertical-align: middle; }
  .app-comp-table .app-num { text-align: center; font-weight: 700; }
  .app-comp-table .app-blank { text-align: center; }
  .app-comp-total td { font-size: 8.7pt; padding: 4.5px 6px; }

  .app-final-banner { margin-top: 8px; border: 1px solid #000; background: #e5e7eb; text-align: center; font-weight: 700; font-size: 9.5pt; padding: 3px 6px; }
  .app-final-table { margin-top: 4px; }
  .app-final-table th { font-size: 9pt; padding: 4px 5px; }
  .app-final-table td { font-size: 8.8pt; padding: 3.5px 6px; }
  .app-center { text-align: center; vertical-align: middle !important; }

  .app-two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 8px; }
  .app-section-heading { font-weight: 700; font-size: 9pt; margin: 8px 0 3px; }
  .app-two-col .app-section-heading { margin-top: 0; }
  .app-box-table th { font-size: 8.6pt; padding: 3.5px 6px; }
  .app-write-box { height: 48px; vertical-align: top; }

  .app-ack-space { height: 26px; }
  .app-comment-text { min-height: 26px; font-size: 8.6pt; white-space: pre-line; padding: 4px 2px 6px; }
  .app-ack-dots { border-bottom: 1px dotted #000; margin-bottom: 4px; }
  .app-ack-row { display: flex; justify-content: space-between; font-size: 9pt; margin-bottom: 6px; padding: 0 2px; }

  .app-approval-table th { font-size: 8.8pt; padding: 4px 5px; }
  .app-approval-table td { font-size: 8.8pt; padding: 6px 6px; height: 34px; }

  .app-hr-heading { display: flex; justify-content: space-between; gap: 12px; font-size: 9.2pt; margin: 0 0 5px; flex-wrap: wrap; }
  .app-leave-table th { font-size: 8.8pt; padding: 4px 5px; }
  .app-leave-table td { font-size: 8.8pt; padding: 4px 6px; height: 24px; }
  .app-remarks-table { margin-top: -1px; }
  .app-remarks-table th { font-size: 8.8pt; padding: 4px 6px; }
  .app-remarks-table td { font-size: 8.8pt; padding: 8px 6px; vertical-align: bottom; }
  .app-quarter-cell { vertical-align: top !important; padding: 7px 6px !important; }
  .app-quarter-line { margin-top: 10px; }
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
      <span class="lbl">Time Period:</span><strong>01.01.${escapeHtml(year)} - 30.10.${escapeHtml(year)}</strong>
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
      <col style="width:25.2%" />
      <col style="width:5.5%" />
      <col style="width:7.5%" />
      <col style="width:7.5%" />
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
        <th>KPI Measures</th>
        <th>Self Evaluation</th>
        <th>Supervisor</th>
      </tr>
    </thead>
    <tbody>
      ${tableBody}
    </tbody>
    <tfoot>
      <tr class="total-row">
        <td colspan="7">
          TOTAL SUMMARY: ${escapeHtml(summary.total_kpas)} KPAs · ${escapeHtml(summary.total_kpis)} KPIs · ${escapeHtml(summary.total_items)} Activities/Tasks
        </td>
        <td class="center">${fmtPct(summary.total_weight_pct)}</td>
        <td class="center self-eval-total">${hasAnySelfEval ? fmtPct(selfEvalTotal) : '&nbsp;'}</td>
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
${appraisalHtml}
</body>
</html>`;
}
