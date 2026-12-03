import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownToLine, ArrowUpDown, Building2, ChevronLeft, ChevronRight,
  LayoutGrid, List, Pencil, Plus, Search, ShieldCheck, Trash2, Users, X,
} from 'lucide-react';
import { Avatar, Empty } from '../../components/ui.jsx';
import './people-directory.css';

const idEquals = (a, b) => String(a) === String(b);
const directoryAccount = user => !!user?.email?.endsWith('@directory.cpstl.invalid');

const roleLabels = {
  super_admin: 'Super admin',
  dept_admin: 'Department admin',
  md: 'MD / executive',
  plan_editor: 'Plan editor',
  member: 'Team member',
};

const roleTones = {
  super_admin: 'is-super',
  dept_admin: 'is-dept',
  md: 'is-md',
  plan_editor: 'is-editor',
  member: 'is-member',
};

const respShort = {
  hof: 'HOF',
  manager: 'Mgr / Sup',
  employee: 'Member',
};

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

export default function PeopleDirectory({
  data,
  isSuperAdmin,
  scopedDepartments,
  currentUserId,
  query,
  onQueryChange,
  statusFilter,
  onStatusFilterChange,
  departmentFilter,
  onDepartmentFilterChange,
  onAddPerson,
  onEditPerson,
  onRemovePerson,
  onExport,
}) {
  const [roleFilter, setRoleFilter] = useState('all');
  const [sortBy, setSortBy] = useState('name_asc');
  const [viewMode, setViewMode] = useState('table');
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(0);

  const deptMap = useMemo(() => {
    const map = new Map();
    data.departments.forEach(d => map.set(String(d.id), d));
    return map;
  }, [data.departments]);

  const membershipsByUser = useMemo(() => {
    const map = new Map();
    data.memberships.forEach(m => {
      const key = String(m.user_id);
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(m);
    });
    return map;
  }, [data.memberships]);

  const stats = useMemo(() => {
    let active = 0;
    let inactive = 0;
    let leaders = 0;
    data.users.forEach(u => {
      if (u.is_active) active += 1;
      else inactive += 1;
      const ms = membershipsByUser.get(String(u.id)) || [];
      if (u.is_active && ms.some(m => m.responsibility === 'hof' || m.responsibility === 'manager')) {
        leaders += 1;
      }
    });
    return { total: data.users.length, active, inactive, leaders };
  }, [data.users, membershipsByUser]);

  const filteredUsers = useMemo(() => {
    const term = query.trim().toLowerCase();
    const list = data.users.filter(u => {
      const ms = membershipsByUser.get(String(u.id)) || [];
      if (statusFilter === 'active' && !u.is_active) return false;
      if (statusFilter === 'inactive' && u.is_active) return false;
      if (departmentFilter !== 'all' && !ms.some(m => idEquals(m.department_id, departmentFilter))) return false;
      if (roleFilter !== 'all') {
        if (roleFilter === 'hof' && !ms.some(m => m.responsibility === 'hof')) return false;
        else if (roleFilter === 'manager' && !ms.some(m => m.responsibility === 'manager')) return false;
        else if (roleFilter === 'unassigned' && (u.system_role !== 'member' || ms.length > 0)) return false;
        else if (!['hof', 'manager', 'unassigned'].includes(roleFilter) && u.system_role !== roleFilter) return false;
      }
      if (!term) return true;
      const deptNames = ms.map(m => deptMap.get(String(m.department_id))?.name || '').join(' ');
      return [u.name, u.email, u.employee_number, u.designation, u.grade, u.personnel_area, deptNames]
        .some(v => String(v || '').toLowerCase().includes(term));
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'name_desc') return String(b.name || '').localeCompare(String(a.name || ''));
      if (sortBy === 'epf_asc') return String(a.employee_number || '').localeCompare(String(b.employee_number || ''), undefined, { numeric: true });
      if (sortBy === 'epf_desc') return String(b.employee_number || '').localeCompare(String(a.employee_number || ''), undefined, { numeric: true });
      return String(a.name || '').localeCompare(String(b.name || ''));
    });
    return sorted;
  }, [data.users, membershipsByUser, deptMap, query, statusFilter, departmentFilter, roleFilter, sortBy]);

  const filterKey = `${query}|${statusFilter}|${departmentFilter}|${roleFilter}|${sortBy}|${pageSize}`;
  useEffect(() => { setPage(0); }, [filterKey]);

  const totalPages = Math.max(1, Math.ceil(filteredUsers.length / pageSize));
  const safePage = Math.min(page, totalPages - 1);
  const start = safePage * pageSize;
  const pageUsers = filteredUsers.slice(start, start + pageSize);
  const pageNumbers = buildPageNumbers(safePage, totalPages);

  const hasFilters = Boolean(query.trim()) || statusFilter !== 'all' || departmentFilter !== 'all' || roleFilter !== 'all';

  function resetFilters() {
    onQueryChange('');
    onStatusFilterChange('all');
    onDepartmentFilterChange('all');
    setRoleFilter('all');
  }

  function emailCaption(user) {
    if (directoryAccount(user)) return 'EPF sign-in';
    if (user.email?.endsWith('@pending.cpstl.invalid')) return 'Work email pending';
    return user.email;
  }

  return (
    <div className="people-dir">
      {/* Executive Hero Banner */}
      <section className="people-dir-hero" aria-label="People directory header">
        <div className="people-dir-hero-copy">
          <div className="people-dir-eyebrow">
            <Users size={13} /> Workforce Directory
          </div>
          <h1>People</h1>
          <div className="people-dir-metrics">
            <span className="people-dir-metric">{stats.total.toLocaleString()} Total</span>
            <span className="people-dir-metric">
              <span className="people-dir-metric-dot is-green" /> {stats.active.toLocaleString()} Active
            </span>
            {stats.inactive > 0 && (
              <span className="people-dir-metric">
                <span className="people-dir-metric-dot is-amber" /> {stats.inactive.toLocaleString()} Inactive
              </span>
            )}
            <span className="people-dir-metric">
              <span className="people-dir-metric-dot is-purple" /> {stats.leaders.toLocaleString()} Leadership
            </span>
          </div>
        </div>
        <div className="people-dir-actions">
          <button
            type="button"
            className="bento-hero-btn"
            disabled={!filteredUsers.length}
            onClick={() => onExport(filteredUsers)}
          >
            <ArrowDownToLine size={15} /> Export CSV
          </button>
          <button type="button" className="bento-hero-btn is-primary" onClick={onAddPerson}>
            <Plus size={16} /> Add person
          </button>
        </div>
      </section>

      {/* Main Directory Card */}
      <section className="people-dir-card">
        {/* Smart Filter & Search Toolbar */}
        <div className="people-dir-toolbar">
          <div className="people-dir-toolbar-row">
            <div className="people-dir-search">
              <Search size={16} className="people-dir-search-icon" aria-hidden="true" />
              <input
                type="search"
                value={query}
                onChange={e => onQueryChange(e.target.value)}
                placeholder="Search by EPF, name, designation, grade, or department…"
                aria-label="Search people directory"
              />
              {query && (
                <button
                  type="button"
                  className="people-dir-search-clear"
                  aria-label="Clear search"
                  onClick={() => onQueryChange('')}
                >
                  <X size={14} />
                </button>
              )}
            </div>

            <div className="people-dir-segmented" role="group" aria-label="Status filter">
              <button
                type="button"
                className={statusFilter === 'all' ? 'is-active' : ''}
                onClick={() => onStatusFilterChange('all')}
              >
                All <span className="people-dir-seg-count">{stats.total}</span>
              </button>
              <button
                type="button"
                className={statusFilter === 'active' ? 'is-active' : ''}
                onClick={() => onStatusFilterChange('active')}
              >
                Active
              </button>
              <button
                type="button"
                className={statusFilter === 'inactive' ? 'is-active' : ''}
                onClick={() => onStatusFilterChange('inactive')}
              >
                Inactive
              </button>
            </div>

            <div className="people-dir-segmented people-dir-view-toggle" role="group" aria-label="Display layout">
              <button
                type="button"
                className={viewMode === 'table' ? 'is-active' : ''}
                aria-pressed={viewMode === 'table'}
                onClick={() => setViewMode('table')}
              >
                <List size={14} /> Table
              </button>
              <button
                type="button"
                className={viewMode === 'cards' ? 'is-active' : ''}
                aria-pressed={viewMode === 'cards'}
                onClick={() => setViewMode('cards')}
              >
                <LayoutGrid size={14} /> Cards
              </button>
            </div>
          </div>

          <div className="people-dir-toolbar-row">
            {(isSuperAdmin || scopedDepartments.length > 1) && (
              <label className="people-dir-select">
                <Building2 size={14} aria-hidden="true" />
                <select
                  aria-label="Filter by department"
                  value={departmentFilter}
                  onChange={e => onDepartmentFilterChange(e.target.value)}
                >
                  <option value="all">All departments</option>
                  {scopedDepartments.map(d => (
                    <option value={String(d.id)} key={d.id}>{d.name}</option>
                  ))}
                </select>
              </label>
            )}

            <label className="people-dir-select">
              <ShieldCheck size={14} aria-hidden="true" />
              <select
                aria-label="Filter by role"
                value={roleFilter}
                onChange={e => setRoleFilter(e.target.value)}
              >
                <option value="all">All roles</option>
                <option value="super_admin">Super admin</option>
                <option value="dept_admin">Department admin</option>
                <option value="plan_editor">Plan editor</option>
                <option value="md">MD / executive</option>
                <option value="hof">Head of function (HOF)</option>
                <option value="manager">Manager / Deputy Manager / Supervisor</option>
                <option value="member">Team member</option>
                <option value="unassigned">Unassigned department</option>
              </select>
            </label>

            <label className="people-dir-select">
              <ArrowUpDown size={14} aria-hidden="true" />
              <select
                aria-label="Sort people"
                value={sortBy}
                onChange={e => setSortBy(e.target.value)}
              >
                <option value="name_asc">Name (A → Z)</option>
                <option value="name_desc">Name (Z → A)</option>
                <option value="epf_asc">EPF (Low → High)</option>
                <option value="epf_desc">EPF (High → Low)</option>
              </select>
            </label>

            {hasFilters && (
              <button type="button" className="people-dir-reset" onClick={resetFilters}>
                Reset filters ({filteredUsers.length} match{filteredUsers.length === 1 ? '' : 'es'})
              </button>
            )}
          </div>
        </div>

        {/* Empty State */}
        {!pageUsers.length ? (
          <Empty
            icon={Users}
            title="No people match your filters"
            text="Try clearing a filter or searching by a different EPF number, name, or department."
            action={hasFilters ? <button type="button" className="btn btn-secondary" onClick={resetFilters}>Reset filters</button> : null}
          />
        ) : viewMode === 'table' ? (
          /* Compact Executive Table View */
          <div className="table-scroll">
            <table className="people-dir-table">
              <thead>
                <tr>
                  <th>Person</th>
                  <th>Department &amp; Role</th>
                  <th>Designation &amp; Grade</th>
                  <th>System Access</th>
                  <th>Status</th>
                  <th><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {pageUsers.map((user, index) => {
                  const ms = membershipsByUser.get(String(user.id)) || [];
                  const canDelete = !idEquals(user.id, currentUserId);
                  return (
                    <tr key={user.id}>
                      <td>
                        <div className="pdir-person">
                          <Avatar name={user.name} src={user.avatar_url} index={start + index} />
                          <div className="pdir-person-info">
                            <div className="pdir-person-head">
                              <strong>{user.name}</strong>
                              {user.employee_number && <span className="pdir-epf">{user.employee_number}</span>}
                            </div>
                            <span className="pdir-sub">{emailCaption(user)}</span>
                          </div>
                        </div>
                      </td>
                      <td>
                        {ms.length ? (
                          <div className="pdir-depts">
                            {ms.slice(0, 2).map(m => {
                              const dept = deptMap.get(String(m.department_id));
                              return (
                                <span className="pdir-dept-pill" key={`${m.department_id}-${m.responsibility}`}>
                                  <span className="pdir-dept-dot" style={{ background: dept?.color || '#c5120c' }} />
                                  <span>{dept?.code || dept?.name || 'Dept'}</span>
                                  <span className="pdir-dept-role">{respShort[m.responsibility] || m.responsibility}</span>
                                </span>
                              );
                            })}
                            {ms.length > 2 && <span className="pdir-dept-pill">+{ms.length - 2} more</span>}
                          </div>
                        ) : (
                          <span className="unassigned">{user.system_role === 'md' ? 'Executive scope' : 'Unassigned'}</span>
                        )}
                      </td>
                      <td>
                        <div className="pdir-designation">{user.designation || '—'}</div>
                        {(user.grade || user.personnel_area) && (
                          <span className="pdir-grade">
                            {[user.grade && `Grade ${user.grade}`, user.personnel_area].filter(Boolean).join(' · ')}
                          </span>
                        )}
                      </td>
                      <td>
                        <span className={`pdir-role-badge ${roleTones[user.system_role] || 'is-member'}`}>
                          {user.system_role !== 'member' && <ShieldCheck size={12} />}
                          {roleLabels[user.system_role] || user.system_role}
                        </span>
                      </td>
                      <td>
                        <span className={`pdir-status ${user.is_active ? 'is-active' : 'is-inactive'}`}>
                          <span className="pdir-status-dot" />
                          {user.is_active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td>
                        <div className="pdir-row-actions">
                          <button
                            type="button"
                            className="icon-button row-edit"
                            title={`Edit ${user.name}`}
                            aria-label={`Edit ${user.name}`}
                            onClick={() => onEditPerson(user)}
                          >
                            <Pencil size={15} />
                          </button>
                          {canDelete && (
                            <button
                              type="button"
                              className="icon-button danger"
                              title={`Remove ${user.name}`}
                              aria-label={`Remove ${user.name}`}
                              onClick={() => onRemovePerson(user)}
                            >
                              <Trash2 size={15} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          /* Profile Cards Grid View */
          <div className="people-dir-grid">
            {pageUsers.map((user, index) => {
              const ms = membershipsByUser.get(String(user.id)) || [];
              const canDelete = !idEquals(user.id, currentUserId);
              return (
                <article className="pdir-card" key={user.id}>
                  <div className="pdir-card-top">
                    <div className="pdir-card-person">
                      <Avatar name={user.name} src={user.avatar_url} index={start + index} />
                      <div className="pdir-card-name">
                        <strong>{user.name}</strong>
                        <div className="pdir-card-meta">
                          {user.employee_number && <span className="pdir-epf">{user.employee_number}</span>}
                          <span className={`pdir-status ${user.is_active ? 'is-active' : 'is-inactive'}`}>
                            <span className="pdir-status-dot" />
                            {user.is_active ? 'Active' : 'Inactive'}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="pdir-card-body">
                    <div>
                      <div className="pdir-designation">{user.designation || 'Designation not set'}</div>
                      <span className="pdir-grade">
                        {[user.grade && `Grade ${user.grade}`, user.personnel_area, emailCaption(user)].filter(Boolean).join(' · ')}
                      </span>
                    </div>

                    {ms.length > 0 && (
                      <div className="pdir-depts">
                        {ms.map(m => {
                          const dept = deptMap.get(String(m.department_id));
                          return (
                            <span className="pdir-dept-pill" key={`${m.department_id}-${m.responsibility}`}>
                              <span className="pdir-dept-dot" style={{ background: dept?.color || '#c5120c' }} />
                              <span>{dept?.name || dept?.code || 'Dept'}</span>
                              <span className="pdir-dept-role">{respShort[m.responsibility] || m.responsibility}</span>
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="pdir-card-foot">
                    <span className={`pdir-role-badge ${roleTones[user.system_role] || 'is-member'}`}>
                      {user.system_role !== 'member' && <ShieldCheck size={12} />}
                      {roleLabels[user.system_role] || user.system_role}
                    </span>
                    <div className="pdir-row-actions">
                      <button
                        type="button"
                        className="btn btn-secondary btn-small"
                        onClick={() => onEditPerson(user)}
                      >
                        <Pencil size={13} /> Edit
                      </button>
                      {canDelete && (
                        <button
                          type="button"
                          className="icon-button danger"
                          title={`Remove ${user.name}`}
                          aria-label={`Remove ${user.name}`}
                          onClick={() => onRemovePerson(user)}
                        >
                          <Trash2 size={15} />
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {/* Pro Pagination Footer */}
        <div className="people-dir-footer">
          <div className="people-dir-footer-left">
            <span>
              {filteredUsers.length
                ? `Showing ${(start + 1).toLocaleString()}–${Math.min(start + pageSize, filteredUsers.length).toLocaleString()} of ${filteredUsers.length.toLocaleString()} people`
                : '0 people'}
            </span>
            <label className="people-dir-pagesize">
              <span>Per page</span>
              <select value={pageSize} onChange={e => setPageSize(Number(e.target.value))}>
                <option value={15}>15</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>
            </label>
          </div>

          <nav className="people-dir-pages" aria-label="People pagination">
            <button
              type="button"
              className="people-dir-page-btn"
              aria-label="Previous page"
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
              aria-label="Next page"
              disabled={safePage >= totalPages - 1}
              onClick={() => setPage(safePage + 1)}
            >
              <ChevronRight size={16} />
            </button>
          </nav>
        </div>
      </section>
    </div>
  );
}
