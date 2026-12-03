import { ClipboardList, FolderTree, LayoutDashboard, ShieldCheck } from 'lucide-react';
import { defaultDeliveryPage, workspacePath } from '../app/workspaceRoutes.js';

export function canFeature(session, key, fallback = true) {
  if (session?.access && Object.hasOwn(session.access, key)) {
    return Boolean(session.access[key]);
  }
  return fallback;
}

export function isHybridPlanDelivery(session) {
  if (!session || session.system_role !== 'member') return false;
  const isHof = Boolean(session.workspaces?.includes('hof'));
  const hasDelivery = !isHof && Boolean(session.workspaces?.some(r => ['manager', 'employee'].includes(r)));
  const hasPlanning = Boolean(session.access?.plan_editor);
  return hasPlanning && hasDelivery;
}

export default function WorkspaceSwitcher({ session, active }) {
  if (!session) return null;
  const role = session.system_role;
  const access = session.access || {};
  const isMember = role === 'member';
  const isHof = isMember && session.workspaces?.includes('hof');
  const hasDelivery = isMember && session.workspaces?.some(r => ['hof', 'manager', 'employee'].includes(r));
  const hasAdmin = role === 'super_admin' || role === 'dept_admin' || Boolean(access.dept_admin);
  const hasPlanning = role === 'plan_editor' || Boolean(access.plan_editor);
  const hybrid = isHybridPlanDelivery(session);

  const options = [];
  if (hasAdmin) {
    options.push({
      id: 'admin',
      label: role === 'super_admin' ? 'Super Admin' : 'Dept Admin',
      href: workspacePath('admin', 'overview'),
      Icon: ShieldCheck,
      isCurrent: active === 'admin',
    });
  }

  if (hybrid) {
    options.push({
      id: 'performance',
      label: 'Performance',
      href: workspacePath('planning', 'overview'),
      Icon: FolderTree,
      isCurrent: active === 'planning' || active === 'delivery',
    });
  } else {
    if (hasPlanning) {
      options.push({
        id: 'planning',
        label: 'Plan Editor',
        href: workspacePath('planning', 'overview'),
        Icon: FolderTree,
        isCurrent: active === 'planning',
      });
    }
    if (isHof) {
      options.push({
        id: 'hof',
        label: 'HOF Dashboard',
        href: workspacePath('hof', 'overview'),
        Icon: LayoutDashboard,
        isCurrent: active === 'hof',
      });
    } else if (hasDelivery) {
      options.push({
        id: 'delivery',
        label: 'My Work',
        href: workspacePath('delivery', defaultDeliveryPage(session)),
        Icon: ClipboardList,
        isCurrent: active === 'delivery',
      });
    }
  }

  if (options.length < 2) return null;

  return (
    <div className="workspace-switcher" aria-label="Switch workspace">
      <small>SWITCH WORKSPACE</small>
      <div className="workspace-switcher-list">
        {options.map(({ id, label, href, Icon, isCurrent }) => (
          <a
            key={id}
            href={href}
            className={`workspace-switcher-pill ${isCurrent ? 'is-current' : ''}`}
            aria-current={isCurrent ? 'page' : undefined}
          >
            <Icon size={13} />
            <span>{label}</span>
          </a>
        ))}
      </div>
    </div>
  );
}
