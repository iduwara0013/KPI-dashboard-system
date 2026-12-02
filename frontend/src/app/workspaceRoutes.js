const pages = {
  admin: ['overview', 'people', 'departments', 'reporting', 'access', 'activity'],
  planning: ['work', 'extra', 'overview', 'plans', 'history', 'allocations', 'results', 'incidents', 'documents'],
  md: ['extra', 'overview', 'departments', 'hofs', 'work', 'incidents', 'documents'],
  hof: ['extra', 'overview', 'breakdown', 'activities', 'own', 'delegated', 'team', 'reviews', 'personal', 'results', 'incidents', 'documents'],
  delivery: ['extra', 'overview', 'activities', 'kpis', 'tasks', 'reviews', 'team', 'personal', 'results', 'incidents', 'documents'],
};

export function workspacePath(workspace, page) {
  return `/${workspace}/${page}`;
}

export function defaultDeliveryPage(user) {
  if (user.workspaces?.includes('manager')) return 'overview';
  return user.workspaces?.includes('employee') ? 'tasks' : 'reviews';
}

export function resolveWorkspace(pathname, user) {
  const path = pathname.replace(/\/$/, '') || '/';
  const role = user.system_role;
  const userAccess = user.access || null;
  const hasFeature = (key, fallback) => (userAccess && Object.hasOwn(userAccess, key) ? Boolean(userAccess[key]) : fallback);
  const isSuperAdmin = role === 'super_admin';
  const isDeptAdmin = role === 'dept_admin' || Boolean(userAccess?.dept_admin);
  const isPlanEditor = role === 'plan_editor' || Boolean(userAccess?.plan_editor);
  const member = role === 'member';
  const hof = member && user.workspaces?.includes('hof');
  const delivery = member && user.workspaces?.some(role => ['hof', 'manager', 'employee'].includes(role));
  if (path === '/delivery/reviews' && hof) return { workspace: 'hof', page: 'reviews' };
  if (path === '/delivery/documents' && hof) return { workspace: 'hof', page: 'documents' };
  const home = { super_admin: 'admin', dept_admin: 'admin', plan_editor: 'planning', md: 'md' }[role]
    ?? (hof ? 'hof' : 'delivery');
  const access = {
    admin: isSuperAdmin || isDeptAdmin,
    planning: isPlanEditor || (delivery && user.can_view_plans),
    md: role === 'md',
    hof,
    delivery,
    display: hasFeature('tv_display', role === 'md' || (member && user.workspaces?.some(role => ['hof', 'manager'].includes(role)))),
    'kpi-results': hasFeature('monthly_kpi', ['md', 'plan_editor', 'member'].includes(role) || isPlanEditor),
  };

  if (path === '/display' || path === '/kpi-results') {
    const workspace = path.slice(1);
    if (!access[workspace]) return { error: 'forbidden' };
    if (workspace === 'kpi-results' && role === 'plan_editor') return { workspace: 'planning', page: 'results' };
    if (workspace === 'kpi-results' && delivery) return { workspace: hof ? 'hof' : 'delivery', page: 'results' };
    return { workspace };
  }

  const [workspace, page = workspace === 'delivery' ? defaultDeliveryPage(user) : 'overview', ...extra]
    = path === '/' ? [home] : path.slice(1).split('/');
  if (extra.length || !Object.hasOwn(pages, workspace) || !pages[workspace].includes(page)) return { error: 'not_found' };
  const editorOnly = workspace === 'planning' && ['allocations', 'extra', 'work'].includes(page);
  const superAdminOnly = workspace === 'admin' && page === 'departments';
  const featureByPage = { results: 'monthly_kpi', extra: 'extra_work', incidents: 'incidents', documents: 'documents' };
  const requiredFeature = featureByPage[page];
  if (
    !access[workspace]
    || (editorOnly && !isPlanEditor)
    || (superAdminOnly && !isSuperAdmin)
    || (requiredFeature && !hasFeature(requiredFeature, true))
  ) {
    return { error: 'forbidden' };
  }
  return { workspace, page };
}

export function extraWorkPath(user) {
  const workspace = user.system_role === 'md' ? 'md' : user.system_role === 'plan_editor' ? 'planning' : user.workspaces?.includes('hof') ? 'hof' : 'delivery';
  return workspacePath(workspace, 'extra');
}

export function incidentsPath(user) {
  const workspace = user.system_role === 'md' ? 'md' : user.system_role === 'plan_editor' ? 'planning' : user.workspaces?.includes('hof') ? 'hof' : 'delivery';
  return workspacePath(workspace, 'incidents');
}

export function documentsPath(user) {
  const workspace = user.system_role === 'md' ? 'md' : user.system_role === 'plan_editor' ? 'planning' : user.workspaces?.includes('hof') ? 'hof' : 'delivery';
  return workspacePath(workspace, 'documents');
}
