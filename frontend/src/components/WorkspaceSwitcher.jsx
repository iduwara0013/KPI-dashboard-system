import { ClipboardList, FolderTree, LayoutDashboard, ShieldCheck } from 'lucide-react';
import { defaultDeliveryPage, workspacePath } from '../app/workspaceRoutes.js';

export function canFeature(session, key, fallback = true) {
  if (session?.access && Object.hasOwn(session.access, key)) {
    return Boolean(session.access[key]);
  }
  return fallback;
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

  const options = [];
  if (hasAdmin) {
    options.push({
      id: 'admin',
      label: role === 'super_admin' ? 'Super Admin' : 'Dept Admin',
      href: workspacePath('admin', 'overview'),
      Icon: ShieldCheck,
    });
  }
  if (hasPlanning) {
    options.push({
      id: 'planning',
      label: 'Plan Editor',
      href: workspacePath('planning', 'overview'),
      Icon: FolderTree,
    });
  }
  if (isHof) {
    options.push({
      id: 'hof',
      label: 'HOF Dashboard',
      href: workspacePath('hof', 'overview'),
      Icon: LayoutDashboard,
    });
  } else if (hasDelivery) {
    options.push({
      id: 'delivery',
      label: 'My Work',
      href: workspacePath('delivery', defaultDeliveryPage(session)),
      Icon: ClipboardList,
    });
  }

  if (options.length < 2) return null;

  return (
    <div className="workspace-switcher" aria-label="Switch workspace">
      <small>SWITCH WORKSPACE</small>
      <div className="workspace-switcher-list">
        {options.map(({ id, label, href, Icon }) => (
          <a
            key={id}
            href={href}
            className={`workspace-switcher-pill ${active === id ? 'is-current' : ''}`}
            aria-current={active === id ? 'page' : undefined}
          >
            <Icon size={13} />
            <span>{label}</span>
          </a>
        ))}
      </div>
    </div>
  );
}
