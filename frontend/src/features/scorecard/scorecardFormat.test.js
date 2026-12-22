import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildScorecardHtml,
  computeRowSpans,
  formatTarget,
  frequencyCode,
} from './scorecardFormat.js';

test('frequencyCode maps standard CPSTL monitoring intervals', () => {
  assert.equal(frequencyCode('Daily'), 'D');
  assert.equal(frequencyCode('Monthly'), 'M');
  assert.equal(frequencyCode('Quarterly'), 'QT');
  assert.equal(frequencyCode('Bi-Annually'), 'BA');
  assert.equal(frequencyCode('Annually'), 'A');
  assert.equal(frequencyCode(''), '—');
});

test('formatTarget formats percent and custom units cleanly', () => {
  assert.equal(formatTarget(99.5, 'percent'), '99.5%');
  assert.equal(formatTarget(30, '%'), '30%');
  assert.equal(formatTarget(12, 'reports'), '12 reports');
  assert.equal(formatTarget(null, 'percent'), '—');
});

test('computeRowSpans groups contiguous Balance Scorecard and KPA rows', () => {
  const { bscSpans, kpaSpans } = computeRowSpans([
    { balance_scorecard: 'Finance', kpa_code: 'KPA-1', plan_code: 'P1' },
    { balance_scorecard: 'Finance', kpa_code: 'KPA-1', plan_code: 'P1' },
    { balance_scorecard: 'Finance', kpa_code: 'KPA-2', plan_code: 'P1' },
    { balance_scorecard: 'Customer', kpa_code: 'KPA-3', plan_code: 'P1' },
  ]);
  assert.deepEqual(bscSpans, [3, 0, 0, 1]);
  assert.deepEqual(kpaSpans, [2, 0, 1, 1]);
});

test('buildScorecardHtml escapes user text and includes totals and dynamic signatories', () => {
  const html = buildScorecardHtml({
    year: 2026,
    period_label: 'Nov-26',
    generated_at: '2026-11-25 13:00',
    person: {
      name: 'A.G.L.C <WIJETHUNGA>',
      employee_number: '11473',
      designation: 'HEAD OF DATA CENTER',
      responsibility_title: 'HEAD OF DATA CENTER',
      grade: 'A5',
      department_name: 'Information Systems',
    },
    summary: {
      total_kpas: 1,
      total_kpis: 1,
      total_items: 1,
      approved_items: 1,
      total_weight_pct: 100,
      overall_confirmed_pct: 60,
      overall_reported_pct: 80,
    },
    rows: [
      {
        ref: 1,
        balance_scorecard: 'Internal Processes',
        plan_code: 'PLAN-2026',
        source_kind: 'Delegated KPI',
        kpa_code: 'KPA-1',
        kpa_title: 'Data Centre Operations',
        kpa_weight_pct: 100,
        kpi_code: 'KPI-1',
        kpi_title: 'Maintain operational readiness',
        kpi_weight_pct: 100,
        target_value: 99.5,
        target_unit: 'percent',
        frequency: 'Monthly',
        source_document: '1. Monthly Financial Statements\n2. UAT Document',
        confirmed_progress: 60,
        achieved_contribution_pct: 60,
        activities: [
          {
            id: 'a1',
            title: 'Check rack equipment & UPS',
            within_kpi_pct: 100,
            overall_pct: 100,
            confirmed_progress: 60,
            status: 'in_progress',
            work_points: null,
            children: [],
          },
        ],
      },
    ],
    signatories: [
      { role_label: 'Prepared / Agreed by', name: 'A.G.L.C WIJETHUNGA', employee_number: '11473', designation: 'Head of Data Center', department: 'Information Systems' },
      { role_label: 'Reviewed by (Direct Supervisor)', name: 'W N A C PRIYASHANTHA FERNANDO', employee_number: '16503', designation: 'Deputy Manager IS', department: 'Information Systems' },
      { role_label: 'Approved by (Head of Function)', name: 'G A S GAJADEERA', employee_number: '14673', designation: 'Chief Information Officer', department: 'Information Systems' },
    ],
  }, 'http://127.0.0.1:5173/cpstl-logo.png');

  assert.match(html, /A\.G\.L\.C &lt;WIJETHUNGA&gt;/);
  assert.match(html, /100%/);
  assert.match(html, /01\.01\.2026 - 30\.10\.2026/);
  assert.match(html, /Done: 60%/);
  assert.doesNotMatch(html, /<th>Freq<\/th>/);
  assert.match(html, /W N A C PRIYASHANTHA FERNANDO/);
  assert.match(html, /G A S GAJADEERA/);
  assert.match(html, /Monthly Financial Statements/);
  assert.match(html, /Source Document for Evaluation/);
  assert.match(html, /<td class="center target-cell">—<\/td>/);
  assert.match(html, /<th>KPI Measures<\/th>/);
  assert.match(html, /<th>Self Evaluation<\/th>\s*<th>Supervisor<\/th>/);
  assert.doesNotMatch(html, /<th>Achieved %<\/th>/);
  assert.match(html, /<td class="center self-eval-cell">&nbsp;<\/td>\s*<td class="center self-eval-cell">&nbsp;<\/td>/);
  assert.doesNotMatch(html, /<th>KPA %<\/th>/);
  assert.doesNotMatch(html, /<th>KPI %<\/th>/);
  assert.doesNotMatch(html, /Additional \/ Extra Work \(Bonus Marks\)/);
  assert.match(html, /Monitoring Frequency:/);
  assert.match(html, /PERFORMANCE APPRAISAL 2026/);
  assert.match(html, /Annexure 9 \(Option I\)/);
  assert.match(html, /MARKS - 5 MARKS X 6 COMPETENCIES = TOTAL 30/);
  assert.match(html, /Total Score for KPI's<\/td>\s*<td class="app-center app-total-score-cell">&nbsp;<\/td>/);
  assert.match(html, /Total Score for Competencies<\/td>\s*<td class="app-center app-total-score-cell">&nbsp;<\/td>/);
  assert.match(html, /<strong>Total Achieved Score<\/strong><\/td>\s*<td class="app-center app-total-score-cell">&nbsp;<\/td>/);
  assert.match(html, /To be completed by HR before the evaluation/);

  const htmlWithSelf = buildScorecardHtml({
    year: 2026,
    period_label: 'Dec-26',
    generated_at: '2026-12-07 16:00',
    person: { name: 'TEST USER', employee_number: '12345', designation: 'ENGINEER', grade: 'A5', department_name: 'IS' },
    summary: { total_kpas: 1, total_kpis: 1, total_items: 1, approved_items: 1, total_weight_pct: 100, overall_confirmed_pct: 60, overall_reported_pct: 60 },
    rows: [
      {
        ref: 1, balance_scorecard: 'Finance', plan_code: 'P1', source_kind: 'Annual Plan',
        kpa_code: 'KPA-1', kpa_title: 'Budget', kpa_weight_pct: 10,
        kpi_code: 'KPI-1', kpi_title: 'Utilize budget', kpi_weight_pct: 10,
        frequency: 'Monthly', source_document: 'Report', confirmed_progress: 60, achieved_contribution_pct: 6,
        activities: [{ id: 'a1', title: 'Act 1', within_kpi_pct: 100, confirmed_progress: 60 }],
      },
    ],
    signatories: [],
  }, 'http://127.0.0.1:5173/cpstl-logo.png', { rows: { 'P1-KPI-1-1': '8.5' }, extra: {} });
  assert.match(htmlWithSelf, /<td class="center self-eval-cell"><strong>8\.5%<\/strong><\/td>\s*<td class="center self-eval-cell">&nbsp;<\/td>/);
  assert.match(htmlWithSelf, /<td class="center self-eval-total">8\.5%<\/td>\s*<td class="center self-eval-total">&nbsp;<\/td>/);
});

test('buildScorecardHtml renders separate Additional / Extra Work bonus table when present', () => {
  const html = buildScorecardHtml({
    year: 2026,
    period_label: 'Dec-26',
    generated_at: '2026-12-02 10:15',
    person: {
      name: 'G PRATHEEP',
      employee_number: '17514',
      designation: 'DATA CENTER SUPERINTENDENT',
      responsibility_title: 'DATA CENTER SUPERINTENDENT',
      grade: 'A5',
      department_name: 'Information Systems',
    },
    summary: {
      total_kpas: 1,
      total_kpis: 1,
      total_items: 1,
      approved_items: 1,
      total_weight_pct: 100,
      overall_confirmed_pct: 80,
      overall_reported_pct: 80,
    },
    rows: [],
    extra_work: [
      {
        ref: 'EW-1',
        id: 'extra-1',
        title: 'Emergency DR Failover Drill',
        instructions: 'Run weekend failover & submit log',
        assigned_by_name: 'A G L C WIJETHUNGA',
        assigned_by_epf: '11473',
        due_date: '2026-12-15',
        weight: 10,
        confirmed_progress: 100,
        reported_progress: 100,
        earned_bonus: 10,
        status: 'approved',
      },
    ],
    extra_work_summary: {
      total_items: 1,
      approved_items: 1,
      total_weight: 10,
      earned_bonus: 10,
      weighted_completion_pct: 100,
    },
    signatories: [],
  }, 'http://127.0.0.1:5173/cpstl-logo.png');

  assert.match(html, /Additional \/ Extra Work \(Bonus Marks\)/);
  assert.match(html, /Emergency DR Failover Drill/);
  assert.match(html, /A G L C WIJETHUNGA/);
  assert.match(html, /<th>Weight \/ Bonus<\/th>/);
  assert.match(html, /<th>Completed %<\/th>/);
  assert.match(html, /<th>Status<\/th>/);
  assert.match(html, /Bonus: \+10%/);
  assert.match(html, /EXTRA WORK BONUS SUMMARY/);
});
