import assert from 'node:assert/strict';
import test from 'node:test';
import { documentsPath, extraWorkPath, incidentsPath, resolveWorkspace } from './workspaceRoutes.js';

const hof = { system_role: 'member', workspaces: ['hof'] };
const employee = { system_role: 'member', workspaces: ['employee'] };

test('extra-work links keep each role in its authorized workspace', () => {
  for (const [user, area] of [[hof, 'hof'], [employee, 'delivery'], [{ system_role: 'md' }, 'md'], [{ system_role: 'plan_editor' }, 'planning']]) {
    assert.equal(extraWorkPath(user), `/${area}/extra`);
    assert.deepEqual(resolveWorkspace(extraWorkPath(user), user), { workspace: area, page: 'extra' });
  }
  assert.deepEqual(resolveWorkspace('/planning/extra', { ...employee, can_view_plans: true }), { error: 'forbidden' });
});

test('service incidents links keep each role in its authorized workspace', () => {
  for (const [user, area] of [[hof, 'hof'], [employee, 'delivery'], [{ system_role: 'md' }, 'md'], [{ system_role: 'plan_editor' }, 'planning']]) {
    assert.equal(incidentsPath(user), `/${area}/incidents`);
    assert.deepEqual(resolveWorkspace(incidentsPath(user), user), { workspace: area, page: 'incidents' });
  }
});

test('evaluation documents links keep each role in its authorized workspace', () => {
  for (const [user, area] of [[hof, 'hof'], [employee, 'delivery'], [{ system_role: 'md' }, 'md'], [{ system_role: 'plan_editor' }, 'planning']]) {
    assert.equal(documentsPath(user), `/${area}/documents`);
    assert.deepEqual(resolveWorkspace(documentsPath(user), user), { workspace: area, page: 'documents' });
  }
  assert.deepEqual(resolveWorkspace('/delivery/documents', hof), { workspace: 'hof', page: 'documents' });
});

test('the home URL still opens the workspace assigned to each role', () => {
  const accounts = [
    [{ system_role: 'super_admin' }, 'admin', 'overview'],
    [{ system_role: 'plan_editor' }, 'planning', 'overview'],
    [{ system_role: 'md' }, 'md', 'overview'],
    [hof, 'hof', 'overview'],
    [{ system_role: 'member', workspaces: ['manager'] }, 'delivery', 'overview'],
    [employee, 'delivery', 'tasks'],
  ];
  for (const [user, workspace, page] of accounts) {
    assert.deepEqual(resolveWorkspace('/', user), { workspace, page });
  }
});

test('direct links restore the selected page and enforce workspace access', () => {
  assert.deepEqual(resolveWorkspace('/hof/team', hof), { workspace: 'hof', page: 'team' });
  assert.deepEqual(resolveWorkspace('/delivery/reviews', hof), { workspace: 'hof', page: 'reviews' });
  assert.deepEqual(resolveWorkspace('/delivery/kpis', employee), { workspace: 'delivery', page: 'kpis' });
  assert.deepEqual(resolveWorkspace('/delivery/activities', employee), { workspace: 'delivery', page: 'activities' });
  assert.deepEqual(resolveWorkspace('/admin/people', hof), { error: 'forbidden' });
  assert.deepEqual(resolveWorkspace('/display', employee), { error: 'forbidden' });
  assert.deepEqual(resolveWorkspace('/display', { system_role: 'member', workspaces: ['manager'] }), { workspace: 'display' });
  assert.deepEqual(resolveWorkspace('/kpi-results', employee), { workspace: 'delivery', page: 'results' });
  assert.deepEqual(resolveWorkspace('/planning/plans', employee), { error: 'forbidden' });
  const planOwner = { ...employee, can_view_plans: true };
  assert.deepEqual(resolveWorkspace('/planning/plans', planOwner), { workspace: 'planning', page: 'plans' });
  assert.deepEqual(resolveWorkspace('/planning/reviewers', planOwner), { error: 'not_found' });
});

test('a typo in a standalone or workspace URL resolves to page not found', () => {
  for (const path of ['/kpi-resultss', '/hof/teamm', '/hof/team/extra']) {
    assert.deepEqual(resolveWorkspace(path, hof), { error: 'not_found' });
  }
});


test('member result links restore the correct workspace sidebar', () => {
  const manager = { system_role: 'member', workspaces: ['manager'] };
  assert.deepEqual(resolveWorkspace('/kpi-results', hof), { workspace: 'hof', page: 'results' });
  assert.deepEqual(resolveWorkspace('/kpi-results', manager), { workspace: 'delivery', page: 'results' });
  assert.deepEqual(resolveWorkspace('/hof/results', hof), { workspace: 'hof', page: 'results' });
  assert.deepEqual(resolveWorkspace('/delivery/results', employee), { workspace: 'delivery', page: 'results' });
  assert.deepEqual(resolveWorkspace('/hof/results', employee), { error: 'forbidden' });
  assert.deepEqual(resolveWorkspace('/hof/personal', hof), { workspace: 'hof', page: 'personal' });
  assert.deepEqual(resolveWorkspace('/kpi-results', { system_role: 'md' }), { workspace: 'kpi-results' });
  assert.deepEqual(resolveWorkspace('/kpi-results', { system_role: 'plan_editor' }), { workspace: 'planning', page: 'results' });
});


test('planning navigation keeps history, allocations and results within authorized routes', () => {
  const editor = { system_role: 'plan_editor' };
  for (const page of ['overview', 'plans', 'history', 'allocations', 'results']) {
    assert.deepEqual(resolveWorkspace(`/planning/${page}`, editor), { workspace: 'planning', page });
  }
  assert.deepEqual(resolveWorkspace('/planning/allocations', { ...employee, can_view_plans: true }), { error: 'forbidden' });
  assert.deepEqual(resolveWorkspace('/planning/results', employee), { error: 'forbidden' });
});

test('HOF reviews keep the HOF workspace while manager reviews keep delivery navigation', () => {
  assert.deepEqual(resolveWorkspace('/hof/reviews', hof), { workspace: 'hof', page: 'reviews' });
  assert.deepEqual(resolveWorkspace('/delivery/reviews', hof), { workspace: 'hof', page: 'reviews' });
  assert.deepEqual(resolveWorkspace('/delivery/reviews', { system_role: 'member', workspaces: ['manager'] }), { workspace: 'delivery', page: 'reviews' });
  assert.deepEqual(resolveWorkspace('/hof/reviews', employee), { error: 'forbidden' });
});

test('department admin accesses scoped admin pages including access matrix and is blocked from departments', () => {
  const deptAdmin = { system_role: 'dept_admin' };
  assert.deepEqual(resolveWorkspace('/', deptAdmin), { workspace: 'admin', page: 'overview' });
  for (const page of ['overview', 'people', 'reporting', 'access', 'activity']) {
    assert.deepEqual(resolveWorkspace(`/admin/${page}`, deptAdmin), { workspace: 'admin', page });
  }
  assert.deepEqual(resolveWorkspace('/admin/departments', deptAdmin), { error: 'forbidden' });
});

test('access matrix grants unlock multi-role workspaces and toggle individual features', () => {
  const hybridEmployee = {
    system_role: 'member',
    workspaces: ['employee'],
    access: {
      plan_editor: true,
      dept_admin: true,
      tv_display: true,
      extra_work: false,
      incidents: false,
      documents: true,
      monthly_kpi: true,
    },
  };
  assert.deepEqual(resolveWorkspace('/planning/plans', hybridEmployee), { workspace: 'planning', page: 'plans' });
  assert.deepEqual(resolveWorkspace('/admin/access', hybridEmployee), { workspace: 'admin', page: 'access' });
  assert.deepEqual(resolveWorkspace('/admin/departments', hybridEmployee), { error: 'forbidden' });
  assert.deepEqual(resolveWorkspace('/display', hybridEmployee), { workspace: 'display' });
  assert.deepEqual(resolveWorkspace('/delivery/extra', hybridEmployee), { error: 'forbidden' });
  assert.deepEqual(resolveWorkspace('/delivery/incidents', hybridEmployee), { error: 'forbidden' });
  assert.deepEqual(resolveWorkspace('/delivery/documents', hybridEmployee), { workspace: 'delivery', page: 'documents' });
});
