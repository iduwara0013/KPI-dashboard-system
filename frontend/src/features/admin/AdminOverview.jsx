import { Suspense, useMemo, useState } from 'react';
import {
  Activity, ArrowRight, Building2, Network, Pencil, Plus, ShieldCheck, X,
} from 'lucide-react';
import { Avatar, BootScreen, Empty } from '../../components/ui.jsx';
import './admin-overview.css';

const idEquals = (a, b) => String(a) === String(b);

const actionLabels = {
  'user.created': 'Added a person',
  'user.updated': 'Updated a person',
  'user.removed': 'Removed a person',
  'department.created': 'Created a department',
  'department.updated': 'Updated a department',
  'department.removed': 'Removed a department',
  'access.updated': 'Updated access matrix',
  'reporting.updated': 'Updated reporting structure',
  'workspace.initialized': 'Initialized workspace',
};

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function formatStamp(value) {
  if (!value) return '';
  const iso = value.includes('T') ? value : `${value.replace(' ', 'T')}${value.includes('Z') ? '' : 'Z'}`;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export default function AdminOverview({
  data,
  session,
  isSuperAdmin,
  scopedDepartments,
  activeUsers,
  activeDepartments,
  hofIds,
  uncovered,
  unassigned,
  onNavigate,
  onSelectDepartmentFilter,
  onAddPerson,
  onAddDepartment,
  onEditDepartment,
  orgChart,
  peoplePreview,
}) {
  const [showOrgChart, setShowOrgChart] = useState(false);

  const userMap = useMemo(() => {
    const map = new Map();
    data.users.forEach(user => map.set(String(user.id), user));
    return map;
  }, [data.users]);

  const managerIds = useMemo(() => new Set(
    data.memberships
      .filter(m => m.responsibility === 'manager' && userMap.get(String(m.user_id))?.is_active)
      .map(m => String(m.user_id)),
  ), [data.memberships, userMap]);

  const activePct = data.users.length ? Math.round((activeUsers.length / data.users.length) * 1000) / 10 : 0;
  const inactiveCount = Math.max(0, data.users.length - activeUsers.length);
  const leadershipCount = new Set([...[...hofIds].map(String), ...managerIds]).size;
  const attentionCount = uncovered.length + unassigned.length;
  const hofCoveragePct = activeDepartments.length
    ? Math.round(((activeDepartments.length - uncovered.length) / activeDepartments.length) * 100)
    : 0;

  // Department headcount stats (sorted largest first)
  const departmentStats = useMemo(() => activeDepartments.map(dept => {
    const deptMembers = data.memberships.filter(
      m => idEquals(m.department_id, dept.id) && userMap.get(String(m.user_id))?.is_active,
    );
    const heads = deptMembers
      .filter(m => m.responsibility === 'hof')
      .map(m => userMap.get(String(m.user_id)))
      .filter(Boolean);
    return {
      ...dept,
      count: deptMembers.length,
      heads,
    };
  }).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)), [activeDepartments, data.memberships, userMap]);

  // For single-department Department Admin, show Top Designations bar chart instead of a 1-row dept chart
  const useDesignationBars = !isSuperAdmin && departmentStats.length <= 1;
  const chartBars = useMemo(() => {
    const palette = ['#c5120c', '#1e3a5f', '#2b6cb0', '#b7791f', '#2f855a', '#6b46c1'];
    if (useDesignationBars) {
      const counts = new Map();
      activeUsers.forEach(u => {
        const key = (u.designation || 'Unassigned designation').trim();
        counts.set(key, (counts.get(key) || 0) + 1);
      });
      return [...counts.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, 6)
        .map(([label, count], idx) => ({
          id: label,
          label,
          count,
          color: palette[idx % palette.length],
          clickable: false,
        }));
    }
    return departmentStats.slice(0, 6).map((dept, idx) => ({
      id: dept.id,
      label: dept.name,
      count: dept.count,
      color: dept.color || palette[idx % palette.length],
      clickable: true,
    }));
  }, [useDesignationBars, activeUsers, departmentStats]);

  const maxBar = Math.max(1, ...chartBars.map(b => b.count));

  // Role & Access Donut Breakdown
  const roleBreakdown = useMemo(() => {
    let adminsEditors = 0;
    let leaders = 0;
    let members = 0;
    const hofSet = new Set([...hofIds].map(String));

    data.users.forEach(user => {
      const uid = String(user.id);
      if (['super_admin', 'dept_admin', 'plan_editor', 'md'].includes(user.system_role)) {
        adminsEditors += 1;
      } else if (hofSet.has(uid) || managerIds.has(uid)) {
        leaders += 1;
      } else {
        members += 1;
      }
    });

    const total = Math.max(1, data.users.length);
    const circumference = 2 * Math.PI * 48; // ~301.59
    const segments = [
      { key: 'members', label: 'Team Members', count: members, color: '#1e3a5f' },
      { key: 'leaders', label: 'Managers / HOF', count: leaders, color: '#c5120c' },
      { key: 'admins', label: 'Admins & Editors', count: adminsEditors, color: '#10b981' },
    ];

    let offset = 0;
    return {
      total: data.users.length,
      circumference,
      segments: segments.map(seg => {
        const length = seg.count > 0 ? Math.max(6, (seg.count / total) * circumference) : 0;
        const currentOffset = offset;
        offset += length;
        return { ...seg, length, offset: currentOffset };
      }),
    };
  }, [data.users, hofIds, managerIds]);

  const recentActivity = data.activity.slice(0, 5);
  const year = new Date().getFullYear();

  return (
    <div className="bento-overview">
      {/* Executive CPSTL Hero Banner */}
      <section className="bento-hero" aria-label="Workspace welcome">
        <div className="bento-hero-copy">
          <div className="bento-hero-eyebrow">
            <span className="bento-hero-dot" aria-hidden="true" />
            {isSuperAdmin ? `CPSTL Administration · ${year} Cycle` : `Department Administration · ${year} Cycle`}
          </div>
          <h1>{greeting()}, {session.name}</h1>
          <p>
            {activeUsers.length.toLocaleString()} active accounts across {activeDepartments.length}{' '}
            {activeDepartments.length === 1 ? 'department' : 'departments'} · Live organization posture
          </p>
        </div>
        <div className="bento-hero-actions">
          <button type="button" className="bento-hero-btn is-primary" onClick={onAddPerson}>
            <Plus size={16} /> Add person
          </button>
          {isSuperAdmin && (
            <button type="button" className="bento-hero-btn" onClick={onAddDepartment}>
              <Building2 size={15} /> Add department
            </button>
          )}
          <button
            type="button"
            className={`bento-hero-btn ${showOrgChart ? 'is-active' : ''}`}
            aria-expanded={showOrgChart}
            onClick={() => setShowOrgChart(v => !v)}
          >
            <Network size={15} /> {showOrgChart ? 'Hide Org Chart' : 'Org Chart'}
          </button>
          <button type="button" className="bento-hero-btn" onClick={() => onNavigate('access')}>
            <ShieldCheck size={15} /> Access Matrix
          </button>
        </div>
      </section>

      {/* Expandable Interactive Organization Chart (cleanly on demand) */}
      {showOrgChart && (
        <section className="bento-org-panel" aria-label="Organization reporting chart">
          <div className="bento-org-header">
            <strong>Organization reporting chart</strong>
            <button
              type="button"
              className="icon-button"
              aria-label="Close organization chart"
              onClick={() => setShowOrgChart(false)}
            >
              <X size={18} />
            </button>
          </div>
          <div className="bento-org-body">
            <Suspense fallback={<BootScreen message="Loading organization chart…" />}>
              {orgChart}
            </Suspense>
          </div>
        </section>
      )}

      {/* Row 1: 4 Upgraded KPI Cards */}
      <section className="bento-kpis" aria-label="Organization summary">
        <button type="button" className="bento-kpi" onClick={() => onNavigate('people')}>
          <div className="bento-kpi-top">
            <span>Active Workforce</span>
            <span className="bento-pill is-green">{activePct}%</span>
          </div>
          <div className="bento-kpi-value">
            {activeUsers.length.toLocaleString()}
            <small>/ {data.users.length.toLocaleString()}</small>
          </div>
          <div className="bento-progress">
            <span className="is-green" style={{ width: `${Math.min(100, activePct)}%` }} />
          </div>
          <div className="bento-kpi-foot">
            {inactiveCount === 0 ? 'All accounts active' : `${inactiveCount} inactive account${inactiveCount > 1 ? 's' : ''}`}
          </div>
        </button>

        <button
          type="button"
          className="bento-kpi"
          onClick={() => onNavigate(isSuperAdmin ? 'departments' : 'reporting')}
        >
          <div className="bento-kpi-top">
            <span>{isSuperAdmin ? 'Active Departments' : 'My Department Scope'}</span>
            <span className="bento-pill is-blue">Live</span>
          </div>
          <div className="bento-kpi-value">{activeDepartments.length}</div>
          <div className="bento-progress">
            <span className="is-blue" style={{ width: activeDepartments.length ? '100%' : '0%' }} />
          </div>
          <div className="bento-kpi-foot">
            {data.memberships.length.toLocaleString()} department membership{data.memberships.length === 1 ? '' : 's'}
          </div>
        </button>

        <button type="button" className="bento-kpi" onClick={() => onNavigate('reporting')}>
          <div className="bento-kpi-top">
            <span>Leadership Assigned</span>
            <span className="bento-pill is-purple">HOF + Mgr</span>
          </div>
          <div className="bento-kpi-value">{leadershipCount}</div>
          <div className="bento-progress">
            <span className="is-purple" style={{ width: `${Math.min(100, Math.max(hofCoveragePct, leadershipCount ? 18 : 0))}%` }} />
          </div>
          <div className="bento-kpi-foot">
            {hofIds.size} HOF · {managerIds.size} Manager{managerIds.size === 1 ? '' : 's'} / Supervisor{managerIds.size === 1 ? '' : 's'}
          </div>
        </button>

        <button
          type="button"
          className="bento-kpi"
          onClick={() => onNavigate(uncovered.length ? 'reporting' : 'people')}
        >
          <div className="bento-kpi-top">
            <span>Needs Attention</span>
            <span className={`bento-pill ${attentionCount > 0 ? 'is-amber' : 'is-green'}`}>
              {attentionCount > 0 ? 'Action' : 'All clear'}
            </span>
          </div>
          <div className={`bento-kpi-value ${attentionCount > 0 ? 'is-amber' : ''}`}>{attentionCount}</div>
          <div className="bento-progress">
            <span
              className={attentionCount > 0 ? 'is-amber' : 'is-green'}
              style={{ width: attentionCount > 0 ? `${Math.min(100, Math.max(20, 100 - hofCoveragePct))}%` : '100%' }}
            />
          </div>
          <div className="bento-kpi-foot">
            {uncovered.length
              ? `${uncovered.length} dept${uncovered.length > 1 ? 's' : ''} need HOF${unassigned.length ? ` · ${unassigned.length} unassigned` : ''}`
              : unassigned.length
                ? `${unassigned.length} unassigned staff`
                : 'All departments have leadership'}
          </div>
        </button>
      </section>

      {/* Row 2: Always-Visible Live Visual Charts */}
      <div className="bento-row">
        <section className="bento-card">
          <div className="bento-card-head">
            <div>
              <h2>{useDesignationBars ? 'Top Designations in Scope' : 'Top Departments by Workforce'}</h2>
              <p>
                {useDesignationBars
                  ? 'Active staff distribution across roles and grades'
                  : 'Click a department bar to view its staff in People'}
              </p>
            </div>
            <span className="count-label">
              {useDesignationBars ? `${activeUsers.length} active` : `${scopedDepartments.length} total`}
            </span>
          </div>
          <div className="bento-card-body">
            {chartBars.length === 0 ? (
              <Empty icon={Building2} title="No workforce data yet" text="Add departments and people to visualize headcount distribution." />
            ) : (
              <div className="bento-bars">
                {chartBars.map(bar => (
                  <button
                    key={bar.id}
                    type="button"
                    className="bento-bar-row"
                    disabled={!bar.clickable}
                    onClick={() => bar.clickable && onSelectDepartmentFilter(bar.id)}
                  >
                    <div className="bento-bar-meta">
                      <span className="bento-bar-label">{bar.label}</span>
                      <span className="bento-bar-count">
                        {bar.count.toLocaleString()}
                        <small>{activeUsers.length ? `${Math.round((bar.count / activeUsers.length) * 100)}%` : ''}</small>
                      </span>
                    </div>
                    <div className="bento-bar-track">
                      <div
                        className="bento-bar-fill"
                        style={{
                          width: `${Math.max(4, Math.round((bar.count / maxBar) * 100))}%`,
                          background: bar.color,
                        }}
                      />
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>

        <section className="bento-card">
          <div className="bento-card-head">
            <div>
              <h2>System Roles &amp; Access</h2>
              <p>Distribution across CPSTL workspace roles</p>
            </div>
          </div>
          <div className="bento-card-body">
            <div className="bento-donut-wrap">
              <svg className="bento-donut-svg" viewBox="0 0 120 120" aria-label="Role breakdown chart">
                <circle cx="60" cy="60" r="48" fill="none" stroke="var(--theme-raised, #edf2f7)" strokeWidth="14" />
                {roleBreakdown.segments.map(seg => seg.length > 0 && (
                  <circle
                    key={seg.key}
                    cx="60"
                    cy="60"
                    r="48"
                    fill="none"
                    stroke={seg.color}
                    strokeWidth="14"
                    strokeDasharray={`${seg.length} ${roleBreakdown.circumference}`}
                    strokeDashoffset={-seg.offset}
                    transform="rotate(-90 60 60)"
                  />
                ))}
                <text x="60" y="57" textAnchor="middle" className="bento-donut-center-num">
                  {roleBreakdown.total.toLocaleString()}
                </text>
                <text x="60" y="72" textAnchor="middle" className="bento-donut-center-sub">
                  ACCOUNTS
                </text>
              </svg>
              <div className="bento-legend">
                {roleBreakdown.segments.map(seg => (
                  <div className="bento-legend-item" key={seg.key}>
                    <span className="bento-legend-label">
                      <span className="bento-legend-dot" style={{ background: seg.color }} />
                      {seg.label}
                    </span>
                    <strong>{seg.count.toLocaleString()}</strong>
                  </div>
                ))}
              </div>
            </div>
          </div>
          <div className="bento-card-foot">
            <span>Role + Feature Matrix enabled</span>
            <button type="button" className="text-button" onClick={() => onNavigate('access')}>
              Manage Access <ArrowRight size={14} />
            </button>
          </div>
        </section>
      </div>

      {/* Row 3: Departments Snapshot + Live Recent Audit Timeline */}
      <div className="bento-row">
        <section className="bento-card">
          <div className="bento-card-head">
            <div>
              <h2>{isSuperAdmin ? 'Departments Snapshot' : 'My Department'}</h2>
              <p>{isSuperAdmin ? 'Leadership coverage and active team headcount' : 'Your assigned department scope'}</p>
            </div>
            <button
              type="button"
              className="text-button"
              onClick={() => onNavigate(isSuperAdmin ? 'departments' : 'reporting')}
            >
              {isSuperAdmin ? `View all ${scopedDepartments.length}` : 'Reporting structure'} <ArrowRight size={14} />
            </button>
          </div>
          {departmentStats.length === 0 ? (
            <div className="bento-card-body">
              <Empty icon={Building2} title="No active departments" text="Create your first department to connect staff and HOF leadership." />
            </div>
          ) : (
            <div className="bento-dept-list">
              {departmentStats.slice(0, 5).map(dept => {
                const head = dept.heads[0] || null;
                return (
                  <div className="bento-dept-item" key={dept.id}>
                    <div className="bento-dept-left">
                      <span
                        className="bento-dept-code"
                        style={{ background: `${dept.color || '#c5120c'}1a`, color: dept.color || '#c5120c' }}
                      >
                        {(dept.code || dept.name.slice(0, 2)).slice(0, 4)}
                      </span>
                      <div className="bento-dept-info">
                        <strong>{dept.name}</strong>
                        <div className="bento-dept-sub">
                          {head ? (
                            <>
                              <Avatar name={head.name} src={head.avatar_url} small />
                              <span>HOF: {head.name} · {dept.count.toLocaleString()} staff</span>
                            </>
                          ) : (
                            <span>HOF not assigned · {dept.count.toLocaleString()} staff</span>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="bento-dept-right">
                      <span className={`bento-pill ${head ? 'is-green' : 'is-amber'}`}>
                        {head ? 'HOF Connected' : 'Needs HOF'}
                      </span>
                      {isSuperAdmin && onEditDepartment && (
                        <button
                          type="button"
                          className="icon-button row-edit"
                          aria-label={`Edit ${dept.name}`}
                          onClick={() => onEditDepartment(dept)}
                        >
                          <Pencil size={15} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="bento-card">
          <div className="bento-card-head">
            <div>
              <h2>Recent Audit Activity</h2>
              <p>Latest administrative updates</p>
            </div>
            <button type="button" className="text-button" onClick={() => onNavigate('activity')}>
              Full log <ArrowRight size={14} />
            </button>
          </div>
          <div className="bento-card-body">
            {recentActivity.length === 0 ? (
              <Empty icon={Activity} title="No recent updates" text="Changes to people, access, and departments will appear here." />
            ) : (
              <div className="bento-timeline">
                {recentActivity.map(item => {
                  const tone = item.action?.startsWith('department')
                    ? 'is-dept'
                    : item.action?.startsWith('user')
                      ? 'is-user'
                      : 'is-other';
                  return (
                    <div className="bento-timeline-item" key={item.id}>
                      <span className={`bento-timeline-dot ${tone}`} aria-hidden="true" />
                      <div className="bento-timeline-copy">
                        <strong>{actionLabels[item.action] || item.action}</strong>
                        <p>{item.subject}</p>
                        <small>{item.actor_name || 'System'} · {formatStamp(item.created_at)}</small>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Row 4: Compact People Directory Preview */}
      {peoplePreview}
    </div>
  );
}
