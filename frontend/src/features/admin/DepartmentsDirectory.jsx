import { useMemo, useState } from 'react';
import {
  ArrowRight, ArrowUpDown, Building2, LayoutGrid, List, Network,
  Pencil, Plus, Search, Trash2, Users, X,
} from 'lucide-react';
import { Avatar, Empty, RouteLink } from '../../components/ui.jsx';
import './departments-directory.css';

const idEquals = (a, b) => String(a) === String(b);

export default function DepartmentsDirectory({
  data,
  onAddDepartment,
  onEditDepartment,
  onRemoveDepartment,
  onViewDepartmentPeople,
}) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [sortBy, setSortBy] = useState('name_asc');
  const [viewMode, setViewMode] = useState('cards');

  const userMap = useMemo(() => {
    const map = new Map();
    data.users.forEach(u => map.set(String(u.id), u));
    return map;
  }, [data.users]);

  const enriched = useMemo(() => data.departments.map(dept => {
    const ms = data.memberships.filter(
      m => idEquals(m.department_id, dept.id) && userMap.get(String(m.user_id))?.is_active,
    );
    const heads = ms
      .filter(m => m.responsibility === 'hof')
      .map(m => userMap.get(String(m.user_id)))
      .filter(Boolean);
    const managers = ms.filter(m => m.responsibility === 'manager').length;
    return {
      ...dept,
      count: ms.length,
      heads,
      managers,
      hasHof: heads.length > 0,
    };
  }), [data.departments, data.memberships, userMap]);

  const stats = useMemo(() => {
    const active = enriched.filter(d => d.is_active);
    const archived = enriched.length - active.length;
    const withHof = active.filter(d => d.hasHof).length;
    const needsHof = active.length - withHof;
    return {
      total: enriched.length,
      active: active.length,
      archived,
      withHof,
      needsHof,
      memberships: data.memberships.length,
    };
  }, [enriched, data.memberships.length]);

  const maxCount = useMemo(
    () => Math.max(1, ...enriched.map(d => d.count)),
    [enriched],
  );

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    const list = enriched.filter(d => {
      if (filter === 'active' && !d.is_active) return false;
      if (filter === 'archived' && d.is_active) return false;
      if (filter === 'with_hof' && (!d.is_active || !d.hasHof)) return false;
      if (filter === 'needs_hof' && (!d.is_active || d.hasHof)) return false;
      if (!term) return true;
      const headNames = d.heads.map(h => h.name).join(' ');
      return [d.name, d.code, d.description, headNames]
        .some(v => String(v || '').toLowerCase().includes(term));
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'people_desc') return b.count - a.count || a.name.localeCompare(b.name);
      if (sortBy === 'people_asc') return a.count - b.count || a.name.localeCompare(b.name);
      if (sortBy === 'code_asc') return String(a.code || '').localeCompare(String(b.code || ''), undefined, { numeric: true });
      return a.name.localeCompare(b.name);
    });
    return sorted;
  }, [enriched, query, filter, sortBy]);

  const hasFilters = Boolean(query.trim()) || filter !== 'all';

  return (
    <div className="depts-dir">
      {/* Executive Hero Header */}
      <section className="depts-dir-hero" aria-label="Departments header">
        <div className="depts-dir-hero-copy">
          <div className="people-dir-eyebrow">
            <Building2 size={13} /> Organization Units
          </div>
          <h1>Departments</h1>
          <div className="people-dir-metrics">
            <span className="people-dir-metric">{stats.active} Active</span>
            {stats.archived > 0 && <span className="people-dir-metric">{stats.archived} Archived</span>}
            <span className="people-dir-metric">{stats.memberships.toLocaleString()} Memberships</span>
            <span className="people-dir-metric">
              <span className="people-dir-metric-dot is-green" /> {stats.withHof} HOF Connected
            </span>
            {stats.needsHof > 0 && (
              <span className="people-dir-metric">
                <span className="people-dir-metric-dot is-amber" /> {stats.needsHof} Needs HOF
              </span>
            )}
          </div>
        </div>
        <div className="depts-dir-actions">
          <RouteLink className="bento-hero-btn" href="/admin/reporting">
            <Network size={15} /> Reporting Structure
          </RouteLink>
          <button type="button" className="bento-hero-btn is-primary" onClick={onAddDepartment}>
            <Plus size={16} /> Add department
          </button>
        </div>
      </section>

      {/* Main Directory Card */}
      <section className="depts-dir-card">
        <div className="people-dir-toolbar">
          <div className="people-dir-toolbar-row">
            <div className="people-dir-search">
              <Search size={16} className="people-dir-search-icon" aria-hidden="true" />
              <input
                type="search"
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Search departments by name, code (e.g. FN-01), or HOF…"
                aria-label="Search departments"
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

            <div className="people-dir-segmented" role="group" aria-label="Department filter">
              <button
                type="button"
                className={filter === 'all' ? 'is-active' : ''}
                onClick={() => setFilter('all')}
              >
                All <span className="people-dir-seg-count">{stats.total}</span>
              </button>
              <button
                type="button"
                className={filter === 'with_hof' ? 'is-active' : ''}
                onClick={() => setFilter('with_hof')}
              >
                HOF Connected <span className="people-dir-seg-count">{stats.withHof}</span>
              </button>
              <button
                type="button"
                className={filter === 'needs_hof' ? 'is-active' : ''}
                onClick={() => setFilter('needs_hof')}
              >
                Needs HOF <span className="people-dir-seg-count">{stats.needsHof}</span>
              </button>
              {stats.archived > 0 && (
                <button
                  type="button"
                  className={filter === 'archived' ? 'is-active' : ''}
                  onClick={() => setFilter('archived')}
                >
                  Archived
                </button>
              )}
            </div>

            <label className="people-dir-select">
              <ArrowUpDown size={14} aria-hidden="true" />
              <select aria-label="Sort departments" value={sortBy} onChange={e => setSortBy(e.target.value)}>
                <option value="name_asc">Name (A → Z)</option>
                <option value="people_desc">Headcount (High → Low)</option>
                <option value="people_asc">Headcount (Low → High)</option>
                <option value="code_asc">Code (A → Z)</option>
              </select>
            </label>

            <div className="people-dir-segmented people-dir-view-toggle" role="group" aria-label="Layout view">
              <button
                type="button"
                className={viewMode === 'cards' ? 'is-active' : ''}
                aria-pressed={viewMode === 'cards'}
                onClick={() => setViewMode('cards')}
              >
                <LayoutGrid size={14} /> Cards
              </button>
              <button
                type="button"
                className={viewMode === 'table' ? 'is-active' : ''}
                aria-pressed={viewMode === 'table'}
                onClick={() => setViewMode('table')}
              >
                <List size={14} /> Table
              </button>
            </div>
          </div>

          {hasFilters && (
            <div className="people-dir-toolbar-row">
              <button
                type="button"
                className="people-dir-reset"
                onClick={() => { setQuery(''); setFilter('all'); }}
              >
                Reset filters ({filtered.length} match{filtered.length === 1 ? '' : 'es'})
              </button>
            </div>
          )}
        </div>

        {/* Content */}
        {!filtered.length ? (
          <Empty
            icon={Building2}
            title={hasFilters ? 'No departments match your filters' : 'A home for your teams'}
            text={hasFilters ? 'Try clearing the search or choosing another filter.' : 'Create your first department, then connect its people and leadership.'}
            action={hasFilters
              ? <button type="button" className="btn btn-secondary" onClick={() => { setQuery(''); setFilter('all'); }}>Reset filters</button>
              : <button type="button" className="btn btn-primary" onClick={onAddDepartment}><Plus size={16} /> Add department</button>}
          />
        ) : viewMode === 'cards' ? (
          <div className="depts-grid">
            {filtered.map(dept => {
              const accent = dept.color || '#c5120c';
              const head = dept.heads[0] || null;
              const pct = Math.max(4, Math.round((dept.count / maxCount) * 100));
              return (
                <article className="dept-card" key={dept.id} style={{ '--dept-accent': accent }}>
                  <div className="dept-card-top">
                    <div className="dept-card-ident">
                      <span className="dept-card-icon" style={{ color: accent, background: `${accent}18` }}>
                        <Building2 size={20} />
                      </span>
                      <div className="dept-card-title">
                        <strong title={dept.name}>{dept.name}</strong>
                        <div className="dept-card-code-row">
                          <span className="pdir-epf">{dept.code}</span>
                          <span className={`pdir-status ${dept.is_active ? 'is-active' : 'is-inactive'}`}>
                            <span className="pdir-status-dot" />
                            {dept.is_active ? 'Active' : 'Archived'}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {dept.description && <p className="dept-card-desc">{dept.description}</p>}

                  <div className="dept-card-hof">
                    {head ? (
                      <div className="dept-card-hof-person">
                        <Avatar name={head.name} src={head.avatar_url} small index={dept.id} />
                        <div className="dept-card-hof-copy">
                          <small>Head of function</small>
                          <strong>{dept.heads.map(h => h.name).join(', ')}</strong>
                        </div>
                      </div>
                    ) : (
                      <div className="dept-card-hof-copy">
                        <small>Head of function</small>
                        <strong className="unassigned">Not assigned</strong>
                      </div>
                    )}
                    <span className={`bento-pill ${head ? 'is-green' : 'is-amber'}`}>
                      {head ? 'Ready' : 'Needs HOF'}
                    </span>
                  </div>

                  <div className="dept-card-workforce">
                    <div className="dept-card-wf-row">
                      <span><Users size={12} style={{ verticalAlign: '-1px', marginRight: 4 }} /><strong>{dept.count.toLocaleString()}</strong> active staff</span>
                      <span>{dept.managers} manager{dept.managers === 1 ? '' : 's'}</span>
                    </div>
                    <div className="dept-card-wf-track">
                      <div className="dept-card-wf-fill" style={{ width: `${dept.count ? pct : 0}%`, background: accent }} />
                    </div>
                  </div>

                  <div className="dept-card-foot">
                    <button
                      type="button"
                      className="dept-card-link"
                      onClick={() => onViewDepartmentPeople(dept.id)}
                    >
                      View staff <ArrowRight size={13} />
                    </button>
                    <div className="pdir-row-actions">
                      <button
                        type="button"
                        className="icon-button row-edit"
                        title={`Edit ${dept.name}`}
                        aria-label={`Edit ${dept.name}`}
                        onClick={() => onEditDepartment(dept)}
                      >
                        <Pencil size={15} />
                      </button>
                      <button
                        type="button"
                        className="icon-button danger"
                        title={`Remove ${dept.name}`}
                        aria-label={`Remove ${dept.name}`}
                        onClick={() => onRemoveDepartment(dept)}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="table-scroll">
            <table className="people-dir-table">
              <thead>
                <tr>
                  <th>Department</th>
                  <th>Head of Function</th>
                  <th>Workforce</th>
                  <th>Status</th>
                  <th><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(dept => {
                  const accent = dept.color || '#c5120c';
                  const head = dept.heads[0] || null;
                  const pct = Math.max(4, Math.round((dept.count / maxCount) * 100));
                  return (
                    <tr key={dept.id}>
                      <td>
                        <div className="pdir-person">
                          <span className="dept-card-icon" style={{ color: accent, background: `${accent}18`, width: 34, height: 34 }}>
                            <Building2 size={17} />
                          </span>
                          <div className="pdir-person-info">
                            <div className="pdir-person-head">
                              <strong>{dept.name}</strong>
                              <span className="pdir-epf">{dept.code}</span>
                            </div>
                            {dept.description && <span className="pdir-sub">{dept.description}</span>}
                          </div>
                        </div>
                      </td>
                      <td>
                        {head ? (
                          <div className="head-name">
                            <Avatar name={head.name} src={head.avatar_url} small index={dept.id} />
                            <span>{dept.heads.map(h => h.name).join(', ')}</span>
                          </div>
                        ) : (
                          <span className="bento-pill is-amber">Needs HOF</span>
                        )}
                      </td>
                      <td>
                        <div className="dept-table-wf">
                          <div className="dept-table-wf-bar">
                            <span style={{ width: `${dept.count ? pct : 0}%`, background: accent }} />
                          </div>
                          <strong>{dept.count.toLocaleString()}</strong>
                          <button
                            type="button"
                            className="dept-card-link"
                            style={{ fontSize: 11.5 }}
                            onClick={() => onViewDepartmentPeople(dept.id)}
                          >
                            Staff →
                          </button>
                        </div>
                      </td>
                      <td>
                        <span className={`pdir-status ${dept.is_active ? 'is-active' : 'is-inactive'}`}>
                          <span className="pdir-status-dot" />
                          {dept.is_active ? 'Active' : 'Archived'}
                        </span>
                      </td>
                      <td>
                        <div className="pdir-row-actions">
                          <button
                            type="button"
                            className="icon-button row-edit"
                            title={`Edit ${dept.name}`}
                            aria-label={`Edit ${dept.name}`}
                            onClick={() => onEditDepartment(dept)}
                          >
                            <Pencil size={15} />
                          </button>
                          <button
                            type="button"
                            className="icon-button danger"
                            title={`Remove ${dept.name}`}
                            aria-label={`Remove ${dept.name}`}
                            onClick={() => onRemoveDepartment(dept)}
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="people-dir-footer">
          <span>
            Showing {filtered.length} of {stats.total} departments · Manage memberships from{' '}
            <button type="button" className="dept-card-link" onClick={() => onViewDepartmentPeople('all')}>
              People directory
            </button>
          </span>
        </div>
      </section>
    </div>
  );
}
