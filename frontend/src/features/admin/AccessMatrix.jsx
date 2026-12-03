import { useEffect, useMemo, useState } from 'react';
import {
  Building2, Check, ChevronLeft, ChevronRight, LoaderCircle, Lock, Search,
  ShieldCheck, X,
} from 'lucide-react';
import { request } from '../../services/api.js';
import { Avatar, Empty, ErrorBox } from '../../components/ui.jsx';
import './access-matrix.css';

const ROLE_COLUMNS = [
  { key: 'super_admin', label: 'Super Admin', short: 'Super\nAdmin', superOnly: true },
  { key: 'dept_admin', label: 'Dept Admin', short: 'Dept\nAdmin', superOnly: true },
  { key: 'md', label: 'MD', short: 'MD', superOnly: true },
  { key: 'plan_editor', label: 'Plan Editor', short: 'Plan\nEditor', superOnly: false },
  { key: 'hof', label: 'HOF', short: 'HOF', superOnly: false },
  { key: 'manager', label: 'Manager / Deputy Manager / Supervisor', short: 'Manager /\nSupervisor', superOnly: false },
  { key: 'employee', label: 'Employee', short: 'Employee', superOnly: false },
];

const FEATURE_COLUMNS = [
  { key: 'tv_display', label: 'TV Display', short: 'TV\nDisplay' },
  { key: 'monthly_kpi', label: 'Monthly KPI', short: 'Monthly\nKPI' },
  { key: 'extra_work', label: 'Extra Work', short: 'Extra\nWork' },
  { key: 'incidents', label: 'Incidents', short: 'Incidents' },
  { key: 'documents', label: 'Documents', short: 'Docs' },
  { key: 'scorecard', label: 'Scorecard PDF', short: 'Scorecard\nPDF' },
];

const ALL_COLUMNS = [...ROLE_COLUMNS, ...FEATURE_COLUMNS];
const same = (a, b) => String(a) === String(b);

function buildPageNumbers(current, total) {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i);
  const pages = new Set([0, total - 1, current, current - 1, current + 1]);
  const sorted = [...pages].filter(p => p >= 0 && p < total).sort((a, b) => a - b);
  const out = [];
  sorted.forEach((p, idx) => {
    if (idx > 0 && p - sorted[idx - 1] > 1) out.push('ellipsis');
    out.push(p);
  });
  return out;
}

export default function AccessMatrix({ data, session, isSuperAdmin, scopedDepartments, onRowUpdated, onNotify }) {
  const [query, setQuery] = useState('');
  const [deptFilter, setDeptFilter] = useState('all');
  const [roleFilter, setRoleFilter] = useState('all');
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(0);
  const [busyCells, setBusyCells] = useState({});
  const [error, setError] = useState(null);

  const accessMap = data.access_matrix || {};

  const deptById = useMemo(
    () => new Map(data.departments.map(d => [Number(d.id), d])),
    [data.departments],
  );

  const membershipsByUser = useMemo(() => {
    const map = new Map();
    for (const m of data.memberships) {
      const uid = Number(m.user_id);
      if (!map.has(uid)) map.set(uid, []);
      map.get(uid).push(m);
    }
    return map;
  }, [data.memberships]);

  const filteredUsers = useMemo(() => {
    const q = query.trim().toLowerCase();
    return data.users.filter(user => {
      const uid = Number(user.id);
      const userAccess = accessMap[uid] || {};
      const userMemberships = membershipsByUser.get(uid) || [];
      if (deptFilter !== 'all' && !userMemberships.some(m => same(m.department_id, deptFilter))) {
        return false;
      }
      if (roleFilter === 'active' && !user.is_active) return false;
      if (roleFilter === 'plan_editor' && !userAccess.plan_editor) return false;
      if (roleFilter === 'leaders' && !userAccess.hof && !userAccess.manager) return false;
      if (roleFilter === 'admins' && !userAccess.super_admin && !userAccess.dept_admin) return false;
      if (!q) return true;
      const deptNames = userMemberships.map(m => deptById.get(Number(m.department_id))?.name || '').join(' ');
      return [user.name, user.employee_number, user.designation, user.email, deptNames]
        .some(v => String(v || '').toLowerCase().includes(q));
    });
  }, [data.users, accessMap, membershipsByUser, deptById, query, deptFilter, roleFilter]);

  useEffect(() => { setPage(0); }, [query, deptFilter, roleFilter, pageSize, filteredUsers.length]);

  const totalPages = Math.max(1, Math.ceil(filteredUsers.length / pageSize));
  const safePage = Math.min(page, totalPages - 1);
  const start = safePage * pageSize;
  const pageUsers = filteredUsers.slice(start, start + pageSize);
  const pageNumbers = buildPageNumbers(safePage, totalPages);
  const hasFilters = Boolean(query.trim()) || deptFilter !== 'all' || roleFilter !== 'all';

  function resetFilters() {
    setQuery('');
    setDeptFilter('all');
    setRoleFilter('all');
  }

  function isCellLocked(user, col) {
    if (!user.is_active) return 'Inactive account';
    const uid = Number(user.id);
    const isSelf = same(uid, session.id);
    const userAccess = accessMap[uid] || {};

    if (!isSuperAdmin && col.superOnly) return 'Super Admin only';
    if (!isSuperAdmin && !isSelf && (userAccess.super_admin || userAccess.dept_admin || userAccess.md)) {
      return 'Managed by Super Admin';
    }
    if (isSelf && col.key === 'super_admin' && userAccess.super_admin) return 'Cannot remove your own Super Admin access';
    if (isSelf && col.key === 'dept_admin' && userAccess.dept_admin) return 'Cannot remove your own Dept Admin access';
    if ((userAccess.super_admin || userAccess.md) && ['plan_editor', 'dept_admin', 'hof', 'manager', 'employee'].includes(col.key)) {
      return 'Not applicable for Super Admin / MD';
    }
    return null;
  }

  async function toggleCell(user, col) {
    const uid = Number(user.id);
    const cellId = `${uid}:${col.key}`;
    if (busyCells[cellId]) return;
    const lockedReason = isCellLocked(user, col);
    if (lockedReason) return;

    const currentValue = Boolean(accessMap[uid]?.[col.key]);
    const nextValue = !currentValue;
    const userMemberships = membershipsByUser.get(uid) || [];
    const targetDeptId = deptFilter !== 'all'
      ? Number(deptFilter)
      : (userMemberships[0] ? Number(userMemberships[0].department_id) : undefined);

    setError(null);
    setBusyCells(prev => ({ ...prev, [cellId]: true }));

    try {
      const result = await request(`/admin/access-matrix/${uid}`, {
        method: 'PATCH',
        body: {
          key: col.key,
          enabled: nextValue,
          ...(targetDeptId ? { department_id: targetDeptId } : {}),
        },
      });
      onRowUpdated(uid, result);
      onNotify?.(`${col.label} ${nextValue ? 'enabled' : 'disabled'} for ${user.name}.`);
    } catch (err) {
      setError(err);
    } finally {
      setBusyCells(prev => {
        const next = { ...prev };
        delete next[cellId];
        return next;
      });
    }
  }

  return (
    <div className="access-dir">
      {/* Executive CPSTL Hero Banner */}
      <section className="access-dir-hero" aria-label="Access and roles header">
        <div className="access-dir-hero-copy">
          <div className="people-dir-eyebrow">
            <ShieldCheck size={13} /> Access Control &amp; Permissions
          </div>
          <h1>Access &amp; Roles</h1>
          <p>
            Tick or untick any role or feature to grant or revoke access immediately — no confirmation needed.
            {!isSuperAdmin && ' Scoped to your assigned department; Super Admin, Dept Admin and MD columns are locked.'}
          </p>
        </div>
        <div className="access-hero-legend" aria-hidden="true">
          <span className="access-legend-chip">
            <span className="access-legend-box is-role"><Check size={11} strokeWidth={3} /></span>
            Workspace Role
          </span>
          <span className="access-legend-chip">
            <span className="access-legend-box is-feature"><Check size={11} strokeWidth={3} /></span>
            Feature Access
          </span>
        </div>
      </section>

      {/* Main Matrix Card */}
      <section className="people-dir-card access-matrix-panel">
        <div className="people-dir-toolbar">
          <div className="people-dir-toolbar-row">
            <div className="people-dir-search">
              <Search size={16} className="people-dir-search-icon" aria-hidden="true" />
              <input
                type="search"
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Search by name, EPF, designation, or department…"
                aria-label="Search users in access matrix"
              />
              {query && (
                <button
                  type="button"
                  className="people-dir-search-clear"
                  aria-label="Clear search"
                  onClick={() => setQuery('')}
                >
                  <X size={14} />
                </button>
              )}
            </div>

            <div className="people-dir-segmented" role="group" aria-label="Filter users by role">
              <button type="button" className={roleFilter === 'all' ? 'is-active' : ''} onClick={() => setRoleFilter('all')}>
                All
              </button>
              <button type="button" className={roleFilter === 'active' ? 'is-active' : ''} onClick={() => setRoleFilter('active')}>
                Active
              </button>
              <button type="button" className={roleFilter === 'leaders' ? 'is-active' : ''} onClick={() => setRoleFilter('leaders')}>
                HOF &amp; Mgr
              </button>
              <button type="button" className={roleFilter === 'plan_editor' ? 'is-active' : ''} onClick={() => setRoleFilter('plan_editor')}>
                Plan Editors
              </button>
              {isSuperAdmin && (
                <button type="button" className={roleFilter === 'admins' ? 'is-active' : ''} onClick={() => setRoleFilter('admins')}>
                  Admins
                </button>
              )}
            </div>

            {(isSuperAdmin || scopedDepartments.length > 1) && (
              <label className="people-dir-select">
                <Building2 size={14} aria-hidden="true" />
                <select aria-label="Filter matrix by department" value={deptFilter} onChange={e => setDeptFilter(e.target.value)}>
                  <option value="all">All departments</option>
                  {scopedDepartments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </label>
            )}

            {hasFilters && (
              <button type="button" className="people-dir-reset" onClick={resetFilters}>
                Reset ({filteredUsers.length})
              </button>
            )}
          </div>
        </div>

        {error && <div className="matrix-error-wrap"><ErrorBox error={error} /></div>}

        {!pageUsers.length ? (
          <Empty
            title="No matching users"
            text="Try another search term, role filter, or department."
            action={hasFilters ? <button type="button" className="btn btn-secondary" onClick={resetFilters}>Reset filters</button> : null}
          />
        ) : (
          <>
            <div className="matrix-scroll">
              <table className="matrix-table">
                <thead>
                  <tr className="matrix-group-row">
                    <th className="matrix-sticky-col" rowSpan={2}>User</th>
                    <th colSpan={ROLE_COLUMNS.length} className="matrix-group-roles">Roles</th>
                    <th colSpan={FEATURE_COLUMNS.length} className="matrix-group-features">Feature Access</th>
                  </tr>
                  <tr className="matrix-col-row">
                    {ALL_COLUMNS.map(col => (
                      <th key={col.key} className={col.superOnly ? 'matrix-col-super' : ''}>
                        <span>{col.short}</span>
                        {!isSuperAdmin && col.superOnly && <Lock size={11} className="matrix-col-lock" aria-hidden="true" />}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {pageUsers.map((user, idx) => {
                    const uid = Number(user.id);
                    const userAccess = accessMap[uid] || {};
                    const userMemberships = membershipsByUser.get(uid) || [];
                    const deptLabel = userMemberships
                      .map(m => deptById.get(Number(m.department_id))?.code || deptById.get(Number(m.department_id))?.name)
                      .filter(Boolean)
                      .join(', ');

                    return (
                      <tr key={uid} className={!user.is_active ? 'matrix-row-inactive' : ''}>
                        <td className="matrix-sticky-col">
                          <div className="matrix-user-cell">
                            <Avatar name={user.name} src={user.avatar_url} index={start + idx} small />
                            <div className="matrix-user-meta">
                              <strong>{user.name}{same(uid, session.id) && <span className="matrix-me-tag">You</span>}</strong>
                              <small>
                                {user.employee_number && <span className="matrix-epf-chip">{user.employee_number}</span>}
                                {deptLabel && <span>{deptLabel}</span>}
                                {!user.is_active && <span>· Inactive</span>}
                              </small>
                            </div>
                          </div>
                        </td>
                        {ALL_COLUMNS.map(col => {
                          const cellId = `${uid}:${col.key}`;
                          const checked = Boolean(userAccess[col.key]);
                          const saving = Boolean(busyCells[cellId]);
                          const lockedReason = isCellLocked(user, col);
                          const isFeature = FEATURE_COLUMNS.some(f => f.key === col.key);

                          return (
                            <td key={col.key} className={`matrix-tick-cell ${isFeature ? 'matrix-feature-cell' : ''}`}>
                              <button
                                type="button"
                                role="checkbox"
                                aria-checked={checked}
                                aria-label={`${col.label} for ${user.name}`}
                                title={lockedReason || `${checked ? 'Disable' : 'Enable'} ${col.label} for ${user.name}`}
                                disabled={Boolean(lockedReason) || saving}
                                className={`matrix-tick ${checked ? 'is-checked' : ''} ${isFeature ? 'is-feature' : ''} ${lockedReason ? 'is-locked' : ''}`}
                                onClick={() => toggleCell(user, col)}
                              >
                                {saving ? (
                                  <LoaderCircle size={13} className="spin" />
                                ) : lockedReason && !checked ? (
                                  <Lock size={11} />
                                ) : checked ? (
                                  <Check size={13} strokeWidth={3} />
                                ) : null}
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Pro Pagination Footer */}
            <div className="people-dir-footer">
              <div className="people-dir-footer-left">
                <span>
                  {filteredUsers.length
                    ? `Showing ${(start + 1).toLocaleString()}–${Math.min(start + pageSize, filteredUsers.length).toLocaleString()} of ${filteredUsers.length.toLocaleString()} users`
                    : '0 users'}
                </span>
                <label className="people-dir-pagesize">
                  <span>Per page</span>
                  <select value={pageSize} onChange={e => setPageSize(Number(e.target.value))}>
                    <option value={15}>15</option>
                    <option value={25}>25</option>
                    <option value={50}>50</option>
                  </select>
                </label>
              </div>
              <nav className="people-dir-pages" aria-label="Access matrix pagination">
                <button
                  type="button"
                  className="people-dir-page-btn"
                  aria-label="Previous matrix page"
                  disabled={safePage === 0}
                  onClick={() => setPage(safePage - 1)}
                >
                  <ChevronLeft size={16} />
                </button>
                {pageNumbers.map((item, idx) => item === 'ellipsis' ? (
                  <span className="people-dir-ellipsis" key={`e-${idx}`}>…</span>
                ) : (
                  <button
                    type="button"
                    key={item}
                    className={`people-dir-page-btn ${item === safePage ? 'is-current' : ''}`}
                    aria-current={item === safePage ? 'page' : undefined}
                    onClick={() => setPage(item)}
                  >
                    {item + 1}
                  </button>
                ))}
                <button
                  type="button"
                  className="people-dir-page-btn"
                  aria-label="Next matrix page"
                  disabled={safePage >= totalPages - 1}
                  onClick={() => setPage(safePage + 1)}
                >
                  <ChevronRight size={16} />
                </button>
              </nav>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
