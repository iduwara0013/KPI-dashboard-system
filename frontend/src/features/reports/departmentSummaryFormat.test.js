import assert from 'node:assert/strict';
import test from 'node:test';
import { buildDepartmentCsv, buildDepartmentSummaryHtml } from './departmentSummaryFormat.js';

const sampleSummary = {
  year: 2026,
  generated_at: '2026-03-31 15:00',
  department: { id: 1, name: 'Information Systems', code: 'FN-11', hof_name: 'A G L C WIJETHUNGA', hof_epf: '11473' },
  md: { name: 'Managing Director', designation: 'Managing Director' },
  totals: { total_people: 2, people_with_work: 2, average_confirmed_pct: 87.5, total_deductions: 1 },
  people: [
    {
      user_id: 1, employee_number: '11473', name: 'A G L C WIJETHUNGA', designation: 'CIO', grade: 'A1',
      responsibility: 'hof', responsibility_count: 5, confirmed_completion: 95, timeliness_score: 100,
      deduction_count: 0, deduction_total_pct: 0, monthly_approved: 3, monthly_submissions: 3,
    },
    {
      user_id: 2, employee_number: '=CMD', name: 'Network Officer', designation: 'Systems Engineer', grade: 'A7',
      responsibility: 'employee', responsibility_count: 2, confirmed_completion: 80, timeliness_score: 90,
      deduction_count: 1, deduction_total_pct: 15, monthly_approved: 0, monthly_submissions: 0,
    },
  ],
};

test('buildDepartmentCsv produces UTF-8 BOM Excel CSV and neutralizes formula injection', () => {
  const csv = buildDepartmentCsv(sampleSummary);
  assert.ok(csv.startsWith('\uFEFF"EPF Number","Name"'));
  assert.ok(csv.includes('"\'=CMD"'));
  assert.ok(csv.includes('"Information Systems"'));
  assert.ok(csv.includes('"Live Summary"'));
});

test('buildDepartmentSummaryHtml renders live and frozen snapshot headers cleanly', () => {
  const liveHtml = buildDepartmentSummaryHtml(sampleSummary, 'http://localhost/cpstl-logo.png', null);
  assert.ok(liveHtml.includes('Information Systems'));
  assert.ok(liveHtml.includes('LIVE SUMMARY'));
  assert.ok(liveHtml.includes('-15% (1)'));

  const frozenHtml = buildDepartmentSummaryHtml(sampleSummary, 'http://localhost/cpstl-logo.png', {
    period_code: 'Q1',
    period_label: 'Q1 Appraisal (Jan – Mar)',
    frozen_at: '2026-03-31 16:30:00',
    frozen_by_name: 'A G L C WIJETHUNGA',
    note: 'Q1 HR review locked',
  });
  assert.ok(frozenHtml.includes('FROZEN SNAPSHOT'));
  assert.ok(frozenHtml.includes('Q1 Appraisal (Jan – Mar)'));
  assert.ok(frozenHtml.includes('Q1 HR review locked'));
});
