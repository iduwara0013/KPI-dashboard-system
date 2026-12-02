import { useEffect, useMemo, useState } from 'react';
import {
  Check, ChevronDown, ChevronLeft, ChevronRight, LoaderCircle, Lock, Search,
  ShieldCheck, SlidersHorizontal,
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
const PAGE_SIZE = 12;
const same = (a, b) => String(a) === String(b);

export default function AccessMatrix({ data, session, isSuperAdmin, scopedDepartments, onRowUpdated, onNotify }) {
  const [query, setQuery] = useState('');
  const [deptFilter, setDeptFilter] = useState('all');
  const [roleFilter, setRoleFilter] = useState('all');
  const [page, setPage] = useState(0);
  const [busyCells, setBusyCells] = useState({});
  const [error, setError] = useState(null);

  const accessMap = data.access_matrix || {};

  const deptById = useMemo(
    () => new Map(data.departments.map(d => [Number(d.id), d])),
    [data.departments]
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
      if (q && ![user.name, user.employee_number, user.designation, user.email].some(v => String(v || '').toLowerCase().includes(q))) {
        return false;
      }
      if (deptFilter !== 'all' && !userMemberships.some(m => same(m.department_id, deptFilter))) {
        return false;
      }
      if (roleFilter === 'active' && !user.is_active) return false;
      if (roleFilter === 'plan_editor' && !userAccess.plan_editor) return false;
      if (roleFilter === 'leaders' && !userAccess.hof && !userAccess.manager) return false;
      if (roleFilter === 'admins' && !userAccess.super_admin && !userAccess.dept_admin) return false;
      return true;
    });
  }, [data.users, accessMap, membershipsByUser, query, deptFilter, roleFilter]);

  useEffect(() => { setPage(0); }, [query, deptFilter, roleFilter, filteredUsers.length]);

  const totalPages = Math.max(1, Math.ceil(filteredUsers.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const pageUsers = filteredUsers.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);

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
    <section className="panel access-matrix-panel">
      <div className="panel-heading">
        <div>
          <h2><ShieldCheck size={19} /> User Role &amp; Feature Access Matrix</h2>
          <p>
            Tick or untick any role or feature to grant or revoke access immediately — no confirmation needed.
            {!isSuperAdmin && ' Scoped to your assigned department; Super Admin, Dept Admin and MD columns are locked.'}
          </p>
        </div>
      </div>

      <div className="matrix-toolbar">
        <label className="matrix-search">
          <Search size={16} />
          <input
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search by name, EPF or designation…"
            aria-label="Search users in access matrix"
          />
        </label>
        <div className="matrix-filters">
          {(isSuperAdmin || scopedDepartments.length > 1) && (
            <label className="filter-select">
              <SlidersHorizontal size={15} />
              <select aria-label="Filter matrix by department" value={deptFilter} onChange={e => setDeptFilter(e.target.value)}>
                <option value="all">All departments</option>
                {scopedDepartments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
              <ChevronDown size={13} />
            </label>
          )}
          <label className="filter-select">
            <select aria-label="Filter matrix by role" value={roleFilter} onChange={e => setRoleFilter(e.target.value)}>
              <option value="all">All users ({data.users.length})</option>
              <option value="active">Active only</option>
              <option value="plan_editor">Plan Editors</option>
              <option value="leaders">HOF &amp; Managers</option>
              {isSuperAdmin && <option value="admins">Admins</option>}
            </select>
            <ChevronDown size={13} />
          </label>
        </div>
      </div>

      {error && <div className="matrix-error-wrap"><ErrorBox error={error} /></div>}

      {!pageUsers.length ? (
        <Empty title="No matching users" text="Try another search term or department filter." />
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
                          <Avatar name={user.name} src={user.avatar_url} index={idx} small />
                          <div className="matrix-user-meta">
                            <strong>{user.name}{same(uid, session.id) && <span className="matrix-me-tag">You</span>}</strong>
                            <small>
                              {user.employee_number || '—'}
                              {deptLabel ? ` · ${deptLabel}` : ''}
                              {!user.is_active && ' · Inactive'}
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

          <div className="table-footer">
            <span>
              {filteredUsers.length
                ? `${safePage * PAGE_SIZE + 1}–${Math.min((safePage + 1) * PAGE_SIZE, filteredUsers.length)}`
                : '0'} of {filteredUsers.length} users
            </span>
            <div className="pagination">
              <button className="icon-button" aria-label="Previous matrix page" disabled={safePage === 0} onClick={() => setPage(safePage - 1)}>
                <ChevronLeft size={17} />
              </button>
              <span>Page {safePage + 1} of {totalPages}</span>
              <button className="icon-button" aria-label="Next matrix page" disabled={safePage >= totalPages - 1} onClick={() => setPage(safePage + 1)}>
                <ChevronRight size={17} />
              </button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
