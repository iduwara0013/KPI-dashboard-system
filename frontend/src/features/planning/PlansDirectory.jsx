import { useMemo, useState } from 'react';
import {
  ArrowRight, ArrowUpDown, Building2, CalendarDays, Copy, FileDown, FileSpreadsheet,
  FolderTree, History, LayoutGrid, List, Plus, Search, Trash2, X,
} from 'lucide-react';
import { Avatar, Empty, RouteLink } from '../../components/ui.jsx';
import { workspacePath } from '../../app/workspaceRoutes.js';

const sameId = (a, b) => String(a) === String(b);

export default function PlansDirectory({
  page,
  data,
  editor,
  years,
  query,
  onQueryChange,
  year,
  onYearChange,
  status,
  onStatusChange,
  onNavigate,
  onOpenPlan,
  onCreatePlan,
  onClonePlan,
  onRemovePlan,
  onOpenSummary,
  onScorecard,
}) {
  const [sortBy, setSortBy] = useState('owner_asc');
  const [viewMode, setViewMode] = useState('table');

  const ownerMap = useMemo(() => {
    const map = new Map();
    (data.owners || []).forEach(o => map.set(String(o.id), o));
    return map;
  }, [data.owners]);

  const deptByOwner = useMemo(() => {
    const map = new Map();
    (data.memberships || []).forEach(m => {
      const dept = (data.departments || []).find(d => sameId(d.id, m.department_id));
      if (!dept) return;
      const key = String(m.user_id);
      if (!map.has(key)) map.set(key, []);
      if (!map.get(key).some(d => sameId(d.id, dept.id))) map.get(key).push(dept);
    });
    return map;
  }, [data.memberships, data.departments]);

  const stats = useMemo(() => {
    const all = data.plans || [];
    const published = all.filter(p => p.status === 'published').length;
    const drafts = all.length - published;
    return { total: all.length, published, drafts };
  }, [data.plans]);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    const list = (data.plans || []).filter(plan => {
      const owner = ownerMap.get(String(plan.owner_id));
      if (year !== 'all' && String(plan.year) !== String(year)) return false;
      if (status !== 'all' && plan.status !== status) return false;
      if (!term) return true;
      return [plan.code, plan.title, owner?.name, owner?.employee_number]
        .some(v => String(v || '').toLowerCase().includes(term));
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      const oa = ownerMap.get(String(a.owner_id))?.name || a.title || '';
      const ob = ownerMap.get(String(b.owner_id))?.name || b.title || '';
      if (sortBy === 'year_desc') return (b.year - a.year) || oa.localeCompare(ob);
      if (sortBy === 'kpis_desc') return (b.kpi_count - a.kpi_count) || oa.localeCompare(ob);
      if (sortBy === 'code_asc') return String(a.code || '').localeCompare(String(b.code || ''), undefined, { numeric: true });
      return oa.localeCompare(ob);
    });
    return sorted;
  }, [data.plans, ownerMap, query, year, status, sortBy]);

  const isHistory = page === 'history';
  const hasFilters = Boolean(query.trim()) || year !== 'all' || status !== 'all';

  function resetFilters() {
    onQueryChange('');
    onYearChange('all');
    onStatusChange('all');
  }

  return (
    <div className="plans-dir">
      {/* Executive CPSTL Hero Banner */}
      <section className="plan-ov-hero" aria-label="Plans and history header">
        <div className="plan-ov-hero-copy">
          <div className="bento-hero-eyebrow">
            <span className="bento-hero-dot" aria-hidden="true" />
            {isHistory ? 'Plan Revisions & Audit Trail' : 'Personal Performance Plans'}
          </div>
          <h1>{editor ? 'Plans & History' : 'My Plans & History'}</h1>
          <div className="people-dir-metrics">
            <span className="people-dir-metric">{stats.total} Plans</span>
            <span className="people-dir-metric">
              <span className="people-dir-metric-dot is-green" /> {stats.published} Published
            </span>
            {stats.drafts > 0 && (
              <span className="people-dir-metric">
                <span className="people-dir-metric-dot is-amber" /> {stats.drafts} Draft{stats.drafts === 1 ? '' : 's'}
              </span>
            )}
            {editor && data.department_scoped && (data.departments || []).map(dept => (
              <span className="people-dir-metric" key={dept.id}>
                <Building2 size={12} /> {dept.name}
              </span>
            ))}
          </div>
        </div>

        {editor && (
          <div className="plan-ov-hero-actions">
            {data.departments.length > 0 && (
              <button type="button" className="bento-hero-btn" onClick={onOpenSummary}>
                <FileSpreadsheet size={15} /> Dept summary &amp; freeze
              </button>
            )}
            <button type="button" className="bento-hero-btn is-primary" onClick={onCreatePlan}>
              <Plus size={16} /> Create plan
            </button>
          </div>
        )}
      </section>

      {/* Main Directory Card with Integrated Tabs */}
      <section className="people-dir-card">
        <div className="plans-dir-tabs-bar">
          <nav className="plans-dir-tabs" aria-label="Plan views">
            <RouteLink
              href={workspacePath('planning', 'plans')}
              aria-current={page === 'plans' ? 'page' : undefined}
              className={`plans-dir-tab ${page === 'plans' ? 'is-active' : ''}`}
              onNavigate={() => onNavigate('plans')}
            >
              <FolderTree size={16} />
              <span>Performance plans</span>
              <span className="people-dir-seg-count">{stats.total}</span>
            </RouteLink>
            <RouteLink
              href={workspacePath('planning', 'history')}
              aria-current={page === 'history' ? 'page' : undefined}
              className={`plans-dir-tab ${page === 'history' ? 'is-active' : ''}`}
              onNavigate={() => onNavigate('history')}
            >
              <History size={16} />
              <span>Revision history</span>
            </RouteLink>
          </nav>

          <div className="people-dir-segmented" role="group" aria-label="Display layout">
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

        {/* Unified Search & Filter Toolbar */}
        <div className="people-dir-toolbar">
          <div className="people-dir-toolbar-row">
            <div className="people-dir-search">
              <Search size={16} className="people-dir-search-icon" aria-hidden="true" />
              <input
                type="search"
                value={query}
                onChange={e => onQueryChange(e.target.value)}
                placeholder="Search plans, owners, EPF number, or plan code…"
                aria-label="Search performance plans"
              />
              {query && (
                <button type="button" className="people-dir-search-clear" aria-label="Clear search" onClick={() => onQueryChange('')}>
                  <X size={14} />
                </button>
              )}
            </div>

            {editor && (
              <div className="people-dir-segmented" role="group" aria-label="Filter by plan status">
                <button type="button" className={status === 'all' ? 'is-active' : ''} onClick={() => onStatusChange('all')}>
                  All <span className="people-dir-seg-count">{stats.total}</span>
                </button>
                <button type="button" className={status === 'published' ? 'is-active' : ''} onClick={() => onStatusChange('published')}>
                  Published
                </button>
                <button type="button" className={status === 'draft' ? 'is-active' : ''} onClick={() => onStatusChange('draft')}>
                  Draft
                </button>
              </div>
            )}

            <label className="people-dir-select">
              <CalendarDays size={14} aria-hidden="true" />
              <select aria-label="Filter plans by year" value={year} onChange={e => onYearChange(e.target.value)}>
                <option value="all">All years</option>
                {years.map(y => <option value={String(y)} key={y}>{y}</option>)}
              </select>
            </label>

            <label className="people-dir-select">
              <ArrowUpDown size={14} aria-hidden="true" />
              <select aria-label="Sort plans" value={sortBy} onChange={e => setSortBy(e.target.value)}>
                <option value="owner_asc">Owner (A → Z)</option>
                <option value="year_desc">Year (Newest)</option>
                <option value="kpis_desc">KPIs (High → Low)</option>
                <option value="code_asc">Plan Code (A → Z)</option>
              </select>
            </label>

            {hasFilters && (
              <button type="button" className="people-dir-reset" onClick={resetFilters}>
                Reset ({filtered.length})
              </button>
            )}
          </div>
        </div>

        {/* Empty State or Data View */}
        {!filtered.length ? (
          <Empty
            icon={FolderTree}
            title={hasFilters ? 'No plans match your filters' : editor ? 'Your next plan starts here' : 'No published plans yet'}
            text={hasFilters ? 'Try clearing a filter or searching with another name or EPF.' : editor ? 'Create a draft for a person, then add their KPAs, KPI targets and activities.' : 'Your plan editor will publish your agreed responsibilities here.'}
            action={hasFilters
              ? <button type="button" className="btn btn-secondary" onClick={resetFilters}>Reset filters</button>
              : editor
                ? <button type="button" className="btn btn-primary" onClick={onCreatePlan}><Plus size={16} /> Create your first plan</button>
                : null}
          />
        ) : viewMode === 'cards' ? (
          <div className="plan-ov-deck">
            {filtered.map(plan => {
              const owner = ownerMap.get(String(plan.owner_id));
              const depts = deptByOwner.get(String(plan.owner_id)) || [];
              const allocPct = Math.round(Number(plan.weight_total || 0) * 100);
              const isPublished = plan.status === 'published';
              return (
                <article className={`plan-ov-card ${isPublished ? '' : 'is-draft'}`} key={plan.id}>
                  <div className="plan-ov-card-top">
                    <div className="plan-ov-card-owner">
                      <Avatar name={owner?.name || plan.code} src={owner?.avatar_url} />
                      <div className="plan-ov-card-owner-copy">
                        <strong title={owner?.name}>{owner?.name || 'Owner unavailable'}</strong>
                        <small>
                          {owner?.employee_number ? `EPF ${owner.employee_number}` : plan.code}
                          {depts[0] ? ` · ${depts[0].code || depts[0].name}` : ''}
                        </small>
                      </div>
                    </div>
                    <span className={`bento-pill ${isPublished ? 'is-green' : 'is-amber'}`}>
                      {isPublished ? 'Published' : 'Draft'}
                    </span>
                  </div>

                  <div className="plan-ov-card-title" title={plan.title}>{plan.title}</div>

                  <div className="plan-ov-card-stats">
                    <div><strong>{plan.kpa_count}</strong><small>KPAs</small></div>
                    <div><strong>{plan.kpi_count}</strong><small>KPIs</small></div>
                    <div><strong>{plan.activity_count}</strong><small>Activities</small></div>
                  </div>

                  <div className="plan-ov-card-alloc">
                    <div className="plan-ov-card-alloc-row">
                      <span>{plan.code} · {plan.year}</span>
                      <strong>{allocPct}% allocated</strong>
                    </div>
                    <div className="bento-progress">
                      <span className={allocPct === 100 ? 'is-green' : 'is-amber'} style={{ width: `${Math.min(100, allocPct)}%` }} />
                    </div>
                  </div>

                  <div className="plan-ov-card-foot">
                    <button type="button" className="dept-card-link" onClick={() => onOpenPlan(plan.id, isHistory)}>
                      {isHistory ? 'View revisions' : 'Open plan'} <ArrowRight size={13} />
                    </button>
                    <div className="pdir-row-actions">
                      {onScorecard && plan.owner_id && (
                        <button
                          type="button"
                          className="icon-button"
                          title="Scorecard PDF"
                          aria-label={`Scorecard PDF for ${owner?.name || plan.code}`}
                          onClick={() => onScorecard(plan, owner)}
                        >
                          <FileDown size={15} />
                        </button>
                      )}
                      {editor && !isHistory && plan.can_edit !== false && (
                        <>
                          <button
                            type="button"
                            className="icon-button"
                            title="Clone to another person or year"
                            aria-label={`Clone plan ${plan.code}`}
                            onClick={() => onClonePlan(plan)}
                          >
                            <Copy size={15} />
                          </button>
                          <button
                            type="button"
                            className="icon-button danger"
                            title="Delete plan"
                            aria-label={`Delete plan ${plan.code}`}
                            onClick={() => onRemovePlan(plan)}
                          >
                            <Trash2 size={15} />
                          </button>
                        </>
                      )}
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
                  <th>Personal Plan</th>
                  <th>Plan Owner</th>
                  <th>Structure</th>
                  <th>Allocation</th>
                  <th>Status</th>
                  <th><span className="sr-only">Plan actions</span></th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((plan, idx) => {
                  const owner = ownerMap.get(String(plan.owner_id));
                  const depts = deptByOwner.get(String(plan.owner_id)) || [];
                  const allocPct = Math.round(Number(plan.weight_total || 0) * 100);
                  const isPublished = plan.status === 'published';
                  return (
                    <tr key={plan.id}>
                      <td>
                        <button type="button" className="plans-table-title-btn" onClick={() => onOpenPlan(plan.id, isHistory)}>
                          <span className="plans-table-icon">
                            <FolderTree size={17} />
                          </span>
                          <span className="pdir-person-info">
                            <strong>{plan.title}</strong>
                            <span className="pdir-sub">{plan.code} · {plan.year}</span>
                          </span>
                        </button>
                      </td>
                      <td>
                        <div className="pdir-person">
                          <Avatar name={owner?.name || plan.code} src={owner?.avatar_url} index={idx} small />
                          <div className="pdir-person-info">
                            <div className="pdir-person-head">
                              <strong>{owner?.name || 'Owner unavailable'}</strong>
                              {owner?.employee_number && <span className="pdir-epf">{owner.employee_number}</span>}
                            </div>
                            {depts[0] && <span className="pdir-sub">{depts.map(d => d.name).join(', ')}</span>}
                          </div>
                        </div>
                      </td>
                      <td>
                        <div className="plans-struct-cell">
                          <strong>{plan.kpa_count} KPAs · {plan.kpi_count} KPIs</strong>
                          <span>{plan.activity_count} activities</span>
                        </div>
                      </td>
                      <td>
                        <div className="plans-alloc-cell">
                          <div className="plans-alloc-meta">
                            <strong>{allocPct}%</strong>
                            {allocPct === 100 && <span className="plans-alloc-ok">Balanced</span>}
                          </div>
                          <div className="bento-progress">
                            <span className={allocPct === 100 ? 'is-green' : 'is-amber'} style={{ width: `${Math.min(100, allocPct)}%` }} />
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className={`bento-pill ${isPublished ? 'is-green' : 'is-amber'}`}>
                          {isPublished ? 'Published' : 'Draft'}
                        </span>
                        {plan.can_edit === false && editor && <span className="pdir-sub">Department view only</span>}
                      </td>
                      <td>
                        <div className="pdir-row-actions">
                          {onScorecard && plan.owner_id && (
                            <button
                              type="button"
                              className="icon-button"
                              title="Scorecard PDF"
                              aria-label={`Scorecard PDF for ${owner?.name || plan.code}`}
                              onClick={() => onScorecard(plan, owner)}
                            >
                              <FileDown size={15} />
                            </button>
                          )}
                          <button
                            type="button"
                            className="icon-button"
                            title={isHistory ? `View revision history for ${plan.code}` : `Open ${plan.code}`}
                            aria-label={`Open ${plan.code}`}
                            onClick={() => onOpenPlan(plan.id, isHistory)}
                          >
                            <ArrowRight size={16} />
                          </button>
                          {editor && !isHistory && plan.can_edit !== false && (
                            <>
                              <button
                                type="button"
                                className="icon-button"
                                title="Clone to another person or year"
                                aria-label={`Clone plan ${plan.code}`}
                                onClick={() => onClonePlan(plan)}
                              >
                                <Copy size={15} />
                              </button>
                              <button
                                type="button"
                                className="icon-button danger"
                                title="Delete plan"
                                aria-label={`Delete plan ${plan.code}`}
                                onClick={() => onRemovePlan(plan)}
                              >
                                <Trash2 size={15} />
                              </button>
                            </>
                          )}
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
            Showing {filtered.length} of {stats.total} performance plan{stats.total === 1 ? '' : 's'}
            {isHistory ? ' · Click any plan to inspect its revision history' : ' · One personal plan per person per year'}
          </span>
        </div>
      </section>
    </div>
  );
}
