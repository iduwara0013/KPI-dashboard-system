import { useMemo, useState } from 'react';
import {
  ArrowRight, Building2, CheckCircle2, ClipboardList, FileDown, FileSpreadsheet,
  Network, Search, Target, TrendingUp, UserCheck, Users, X,
} from 'lucide-react';
import { Avatar, Badge, Empty } from '../../components/ui.jsx';
import './hof-overview.css';

function scoreTone(score) {
  const n = Number(score || 0);
  if (n >= 80) return 'is-emerald';
  if (n >= 50) return 'is-blue';
  if (n >= 25) return 'is-amber';
  return 'is-crimson';
}

function gaugeStroke(score) {
  const n = Number(score || 0);
  if (n >= 80) return '#34d399';
  if (n >= 50) return '#60a5fa';
  if (n >= 25) return '#fbbf24';
  return '#f87171';
}

export default function HofOverview({
  session,
  departments,
  department,
  onDepartmentChange,
  year,
  years,
  onYearChange,
  deptStaff,
  deptOverview,
  deptAvgScore,
  deptTotalTasks,
  deptOpTasks,
  deptDelTasks,
  deptCompletedTasks,
  deptPendingReviews,
  ownCount,
  canScorecard,
  onNavigate,
  onOpenScorecard,
  onOpenSummary,
  orgChart,
  orgChartOpen,
  onToggleOrgChart,
}) {
  const [roleFilter, setRoleFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState('score_desc');
  const [barFilter, setBarFilter] = useState('all');

  const activeDeptName = useMemo(() => {
    if (departments.length === 1) return departments[0].name;
    if (department !== 'all') return departments.find(d => String(d.id) === String(department))?.name || 'Department';
    return departments.length > 1 ? `All ${departments.length} departments` : 'Head of Function';
  }, [departments, department]);

  const planCoveragePct = deptStaff.length > 0 ? Math.round((deptOverview.length / deptStaff.length) * 100) : 0;
  const taskCompletionPct = deptTotalTasks > 0 ? Math.round((deptCompletedTasks / deptTotalTasks) * 100) : 0;
  const opSharePct = deptTotalTasks > 0 ? Math.round((deptOpTasks / deptTotalTasks) * 100) : 0;
  const delSharePct = deptTotalTasks > 0 ? Math.max(0, 100 - opSharePct) : 0;

  const tiers = useMemo(() => {
    let onTrack = 0;
    let inProgress = 0;
    let needsFocus = 0;
    for (const s of deptOverview) {
      const val = Number(s.live_score || 0);
      if (val >= 80) onTrack += 1;
      else if (val >= 50) inProgress += 1;
      else needsFocus += 1;
    }
    return { onTrack, inProgress, needsFocus, total: deptOverview.length };
  }, [deptOverview]);

  const rankedAll = useMemo(
    () => [...deptOverview].sort((a, b) => (Number(b.live_score) - Number(a.live_score)) || a.name.localeCompare(b.name)),
    [deptOverview]
  );

  const barRows = useMemo(() => {
    return rankedAll.filter(s => {
      if (barFilter === 'manager') return s.responsibility === 'manager';
      if (barFilter === 'employee') return s.responsibility !== 'manager';
      if (barFilter === 'attention') return Number(s.live_score || 0) < 50;
      return true;
    }).slice(0, 10);
  }, [rankedAll, barFilter]);

  const filteredLeaderboard = useMemo(() => {
    const term = search.trim().toLowerCase();
    const list = rankedAll.map((staff, idx) => ({ ...staff, rank: idx + 1 })).filter(s => {
      if (roleFilter === 'manager' && s.responsibility !== 'manager') return false;
      if (roleFilter === 'employee' && s.responsibility === 'manager') return false;
      if (roleFilter === 'pending' && Number(s.pending_reviews || 0) <= 0) return false;
      if (!term) return true;
      return [s.name, s.employee_number, s.designation].some(v => String(v || '').toLowerCase().includes(term));
    });
    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'score_asc') return (Number(a.live_score) - Number(b.live_score)) || a.name.localeCompare(b.name);
      if (sortBy === 'tasks_desc') return (Number(b.total_tasks) - Number(a.total_tasks)) || (Number(b.live_score) - Number(a.live_score));
      if (sortBy === 'name_asc') return a.name.localeCompare(b.name);
      return (Number(b.live_score) - Number(a.live_score)) || a.name.localeCompare(b.name);
    });
    return sorted;
  }, [rankedAll, roleFilter, search, sortBy]);

  // SVG Radial Gauge math (r = 36, C = 226.19)
  const gaugeR = 36;
  const gaugeC = 2 * Math.PI * gaugeR;
  const avgVal = deptOverview.length ? Math.min(100, Math.max(0, Number(deptAvgScore || 0))) : 0;
  const gaugeOffset = gaugeC - (avgVal / 100) * gaugeC;

  // SVG Donut math (r = 52, C = 326.73)
  const donutR = 52;
  const donutC = 2 * Math.PI * donutR;
  const segments = useMemo(() => {
    if (!tiers.total) return [];
    const items = [
      { key: 'onTrack', count: tiers.onTrack, color: '#10b981' },
      { key: 'inProgress', count: tiers.inProgress, color: '#3b82f6' },
      { key: 'needsFocus', count: tiers.needsFocus, color: '#f59e0b' },
    ].filter(item => item.count > 0);
    let offset = 0;
    return items.map(item => {
      const len = (item.count / tiers.total) * donutC;
      const seg = { ...item, len, offset };
      offset += len;
      return seg;
    });
  }, [tiers, donutC]);

  return (
    <div className="hof-ov">
      {/* ── Executive Command Hero ──────────────────────────────── */}
      <section className="hof-ov-hero" aria-label="Head of Function command overview">
        <div className="hof-ov-hero-grid">
          <div className="hof-ov-hero-left">
            <div className="hof-ov-eyebrow-row">
              <span className="bento-hero-eyebrow"><span className="bento-hero-dot" />CPSTL · Department Command Center</span>
              <span className="hof-ov-dept-pill"><Building2 size={12} />{activeDeptName}</span>
              <span className="hof-ov-dept-pill">{year}</span>
            </div>
            <h1>{activeDeptName}</h1>
            <p className="hof-ov-hero-sub">
              {deptOverview.length > 0
                ? `${deptOverview.length} of ${deptStaff.length} staff have active ${year} plans, tracking ${deptTotalTasks} operational and delivery tasks across your function.`
                : `Leading ${deptStaff.length} staff member${deptStaff.length === 1 ? '' : 's'} — published ${year} performance plans and live scores appear here automatically.`}
            </p>

            <div className="hof-ov-controls">
              <select
                className="hof-ov-scope-select"
                aria-label="Performance year"
                value={year}
                onChange={e => onYearChange(e.target.value)}
              >
                {years.map(val => <option key={val} value={val}>{val}</option>)}
              </select>

              {departments.length > 1 && (
                <select
                  className="hof-ov-scope-select"
                  aria-label="Department scope"
                  value={department}
                  onChange={e => onDepartmentChange(e.target.value)}
                >
                  <option value="all">All my departments ({departments.length})</option>
                  {departments.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              )}

              {departments.length > 0 && (
                <button type="button" className="hof-ov-btn" onClick={onOpenSummary}>
                  <FileSpreadsheet size={14} /> Dept summary &amp; freeze
                </button>
              )}
              {canScorecard && (
                <button type="button" className="hof-ov-btn" onClick={() => onOpenScorecard({ id: session.id, name: session.name })}>
                  <FileDown size={14} /> My Scorecard PDF
                </button>
              )}
              <button type="button" className="hof-ov-btn" onClick={onToggleOrgChart}>
                <Network size={14} /> {orgChartOpen ? 'Hide org chart' : 'Org chart'}
              </button>
              <button type="button" className="hof-ov-btn is-primary" onClick={() => onNavigate('team')}>
                <Users size={14} /> Open department work <ArrowRight size={14} />
              </button>
            </div>
          </div>

          <div className="hof-ov-gauge-card" aria-label="Department average score">
            <div className="hof-ov-gauge-wrap">
              <svg viewBox="0 0 88 88" aria-hidden="true">
                <circle className="hof-ov-gauge-track" cx="44" cy="44" r={gaugeR} />
                <circle
                  className="hof-ov-gauge-arc"
                  cx="44"
                  cy="44"
                  r={gaugeR}
                  stroke={gaugeStroke(avgVal)}
                  strokeDasharray={gaugeC}
                  strokeDashoffset={gaugeOffset}
                />
              </svg>
              <div className="hof-ov-gauge-center">
                <strong>{deptOverview.length ? `${Math.round(avgVal)}%` : '—'}</strong>
                <small>Avg</small>
              </div>
            </div>
            <div className="hof-ov-gauge-meta">
              <span>Department Avg</span>
              <strong>{deptOverview.length ? `${Number(deptAvgScore).toFixed(2)}%` : 'No active plans'}</strong>
              <small>{deptOverview.length} active plan{deptOverview.length === 1 ? '' : 's'} · {deptCompletedTasks}/{deptTotalTasks} done</small>
            </div>
          </div>
        </div>
      </section>

      {orgChartOpen && (
        <section className="hof-ov-org-wrap" aria-label="Organization reporting chart">
          {orgChart}
        </section>
      )}

      {/* ── 4 Executive Bento KPI Cards ─────────────────────────── */}
      <section className="hof-ov-kpis" aria-label="Department key metrics">
        <button type="button" className="hof-ov-kpi" onClick={() => onNavigate('team')}>
          <div className="hof-ov-kpi-top">
            <span className="hof-ov-kpi-label">Department staff</span>
            <span className="hof-ov-kpi-icon is-blue"><Users size={18} /></span>
          </div>
          <div className="hof-ov-kpi-val">{String(deptStaff.length).padStart(2, '0')}</div>
          <div className="bento-progress">
            <span className="is-blue" style={{ width: `${planCoveragePct}%` }} />
          </div>
          <span className="hof-ov-kpi-sub">{deptOverview.length} with active {year} plans ({planCoveragePct}% coverage)</span>
        </button>

        <button type="button" className="hof-ov-kpi" onClick={() => onNavigate('team')}>
          <div className="hof-ov-kpi-top">
            <span className="hof-ov-kpi-label">Department avg score</span>
            <span className="hof-ov-kpi-icon is-crimson"><Target size={18} /></span>
          </div>
          <div className="hof-ov-kpi-val">{deptOverview.length ? `${Number(deptAvgScore).toFixed(2)}%` : '—'}</div>
          <div className="bento-progress">
            <span className={avgVal >= 75 ? 'is-green' : avgVal >= 50 ? 'is-blue' : 'is-amber'} style={{ width: `${avgVal}%` }} />
          </div>
          <span className="hof-ov-kpi-sub">
            {deptOverview.length ? `Independent avg across ${deptOverview.length} plans` : 'No active staff plans yet'}
          </span>
        </button>

        <button type="button" className="hof-ov-kpi" onClick={() => onNavigate('team')}>
          <div className="hof-ov-kpi-top">
            <span className="hof-ov-kpi-label">Active dept tasks</span>
            <span className="hof-ov-kpi-icon is-violet"><ClipboardList size={18} /></span>
          </div>
          <div className="hof-ov-kpi-val">{deptTotalTasks}</div>
          <div className="hof-ov-split-bar" title={`${opSharePct}% Operational · ${delSharePct}% Delivery`}>
            <span className="is-op" style={{ width: `${opSharePct}%` }} />
            <span className="is-del" style={{ width: `${delSharePct}%` }} />
          </div>
          <span className="hof-ov-kpi-sub">{deptOpTasks} operational · {deptDelTasks} delivery ({taskCompletionPct}% at 100%)</span>
        </button>

        <button type="button" className="hof-ov-kpi" onClick={() => onNavigate(deptPendingReviews > 0 ? 'reviews' : 'team')}>
          <div className="hof-ov-kpi-top">
            <span className="hof-ov-kpi-label">Awaiting review</span>
            <span className={`hof-ov-kpi-icon ${deptPendingReviews > 0 ? 'is-amber' : 'is-green'}`}><CheckCircle2 size={18} /></span>
          </div>
          <div className="hof-ov-kpi-val">{String(deptPendingReviews).padStart(2, '0')}</div>
          <div className="bento-progress">
            <span className="is-green" style={{ width: `${taskCompletionPct}%` }} />
          </div>
          <span className="hof-ov-kpi-sub">
            {deptPendingReviews > 0 ? 'Pending submissions to approve' : `${deptCompletedTasks} tasks confirmed at 100%`}
          </span>
        </button>
      </section>

      {/* ── 2-Column Visual Analytics Row ───────────────────────── */}
      {deptOverview.length > 0 && (
        <section className="hof-ov-analytics" aria-label="Department performance analytics">
          {/* Left: Ranked Horizontal Score Bars */}
          <article className="hof-ov-card">
            <div className="hof-ov-card-head">
              <div>
                <h2>Live Score Distribution</h2>
                <p>Click any team member to inspect their tasks, approve work, or adjust marks</p>
              </div>
              <div className="mkpi-status-pills">
                {[
                  ['all', 'All'],
                  ['manager', 'Managers'],
                  ['employee', 'Employees'],
                  ['attention', '< 50%'],
                ].map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className={`mkpi-pill-btn ${barFilter === key ? 'is-active' : ''}`}
                    onClick={() => setBarFilter(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {!barRows.length ? (
              <Empty icon={TrendingUp} title="No staff in this band" text="Try switching the filter pill above to see all active plans." />
            ) : (
              <div className="hof-ov-bars">
                {barRows.map(staff => {
                  const val = Math.min(100, Math.max(0, Number(staff.live_score || 0)));
                  return (
                    <button
                      type="button"
                      className="hof-ov-bar-row"
                      key={`bar-${staff.user_id}-${staff.department_id}`}
                      onClick={() => onNavigate('team', staff.user_id)}
                    >
                      <div className="hof-ov-bar-top">
                        <div className="hof-ov-bar-name">
                          <strong>{staff.name}</strong>
                          <small>{staff.responsibility === 'manager' ? 'Manager' : 'Employee'} · {staff.total_tasks} tasks</small>
                        </div>
                        <span className="hof-ov-bar-pct">{val.toFixed(2)}%</span>
                      </div>
                      <div className="hof-ov-bar-track">
                        <span className={`hof-ov-bar-fill ${scoreTone(val)}`} style={{ width: `${val}%` }} />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </article>

          {/* Right: Health Donut + Work Mix */}
          <article className="hof-ov-card">
            <div className="hof-ov-card-head">
              <div>
                <h2>Performance Health</h2>
                <p>Score bands across {tiers.total} active {year} plan{tiers.total === 1 ? '' : 's'}</p>
              </div>
            </div>

            <div className="hof-ov-donut-wrap">
              <div className="hof-ov-donut-svg">
                <svg viewBox="0 0 142 142" aria-hidden="true">
                  <circle cx="71" cy="71" r={donutR} fill="none" stroke="var(--theme-raised, #eef2f7)" strokeWidth="18" />
                  {segments.map(seg => (
                    <circle
                      key={seg.key}
                      cx="71"
                      cy="71"
                      r={donutR}
                      fill="none"
                      stroke={seg.color}
                      strokeWidth="18"
                      strokeDasharray={`${seg.len} ${donutC - seg.len}`}
                      strokeDashoffset={-seg.offset}
                    />
                  ))}
                </svg>
                <div className="hof-ov-donut-center">
                  <strong>{tiers.total}</strong>
                  <small>Active plans</small>
                </div>
              </div>

              <div className="hof-ov-legend">
                <div className="hof-ov-legend-item">
                  <span className="hof-ov-legend-left"><span className="hof-ov-legend-dot" style={{ background: '#10b981' }} />On track (80%+)</span>
                  <span className="hof-ov-legend-val">{tiers.onTrack}</span>
                </div>
                <div className="hof-ov-legend-item">
                  <span className="hof-ov-legend-left"><span className="hof-ov-legend-dot" style={{ background: '#3b82f6' }} />In progress (50–79%)</span>
                  <span className="hof-ov-legend-val">{tiers.inProgress}</span>
                </div>
                <div className="hof-ov-legend-item">
                  <span className="hof-ov-legend-left"><span className="hof-ov-legend-dot" style={{ background: '#f59e0b' }} />Needs focus (&lt;50%)</span>
                  <span className="hof-ov-legend-val">{tiers.needsFocus}</span>
                </div>
              </div>
            </div>

            <div className="hof-ov-mix-box">
              <div className="hof-ov-mix-row">
                <span>Operational / SLA tasks</span>
                <strong>{deptOpTasks} ({opSharePct}%)</strong>
              </div>
              <div className="hof-ov-mix-row">
                <span>Delivery / Project tasks</span>
                <strong>{deptDelTasks} ({delSharePct}%)</strong>
              </div>
              <div className="hof-ov-mix-row">
                <span>Tasks confirmed at 100%</span>
                <strong>{deptCompletedTasks} / {deptTotalTasks} ({taskCompletionPct}%)</strong>
              </div>
            </div>
          </article>
        </section>
      )}

      {/* ── Ranked Department Staff Leaderboard ─────────────────── */}
      <section className="hof-ov-board" aria-label="Department staff performance">
        <div className="hof-ov-board-toolbar">
          <div className="hof-ov-board-top">
            <div>
              <h2>Department Staff Performance <span className="count-label">{deptOverview.length} active · {deptStaff.length} staff</span></h2>
              <p>Live independent KPI scores — inspect tasks, review submissions, or export individual Scorecard PDFs</p>
            </div>
            <div className="mkpi-status-pills">
              {[
                ['all', 'All active'],
                ['manager', 'Managers'],
                ['employee', 'Employees'],
                ...(deptPendingReviews > 0 ? [['pending', `Pending (${deptPendingReviews})`]] : []),
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`mkpi-pill-btn ${roleFilter === key ? 'is-active' : ''}`}
                  onClick={() => setRoleFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {deptOverview.length > 0 && (
            <div className="hof-ov-board-filters">
              <label className="ew-search">
                <Search size={15} />
                <input
                  aria-label="Search department staff"
                  placeholder="Search by name, EPF or designation…"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                />
                {search && (
                  <button type="button" className="icon-button" aria-label="Clear search" onClick={() => setSearch('')} style={{ padding: 2 }}>
                    <X size={13} />
                  </button>
                )}
              </label>
              <select className="ew-select" aria-label="Sort staff" value={sortBy} onChange={e => setSortBy(e.target.value)}>
                <option value="score_desc">Highest score</option>
                <option value="score_asc">Lowest score</option>
                <option value="tasks_desc">Most tasks</option>
                <option value="name_asc">Name (A–Z)</option>
              </select>
            </div>
          )}
        </div>

        {!deptOverview.length ? (
          <div style={{ padding: '24px 18px' }}>
            <Empty icon={Users} title="No active department KPI plans for this year" text="Published individual plans for staff in your department will appear here automatically." />
          </div>
        ) : !filteredLeaderboard.length ? (
          <div style={{ padding: '24px 18px' }}>
            <Empty
              icon={Search}
              title="No matching staff members"
              text="Try clearing the search text or changing the role filter."
              action={<button type="button" className="btn btn-secondary" onClick={() => { setSearch(''); setRoleFilter('all'); }}>Reset filters</button>}
            />
          </div>
        ) : (
          <div className="hof-ov-rank-list">
            {filteredLeaderboard.map(staff => {
              const score = Math.min(100, Math.max(0, Number(staff.live_score || 0)));
              const rankClass = staff.rank === 1 ? 'is-gold' : staff.rank === 2 ? 'is-silver' : staff.rank === 3 ? 'is-bronze' : '';
              return (
                <article className="hof-ov-staff-row" key={`${staff.year}-${staff.department_id}-${staff.user_id}`}>
                  <span className={`hof-ov-rank-badge ${rankClass}`}>#{staff.rank}</span>

                  <div className="hof-ov-staff-id">
                    <Avatar name={staff.name} src={staff.avatar_url} />
                    <div>
                      <div className="hof-ov-staff-name">
                        <strong>{staff.name}</strong>
                        <Badge tone={staff.responsibility === 'manager' ? 'mint' : 'neutral'}>
                          {staff.responsibility === 'manager' ? 'Manager' : 'Employee'}
                        </Badge>
                      </div>
                      <small>EPF {staff.employee_number}{staff.designation ? ` · ${staff.designation}` : ''}</small>
                    </div>
                  </div>

                  <div className="hof-ov-task-pills">
                    <strong>{staff.total_tasks} tasks</strong>
                    <span>
                      {staff.operational_tasks} ops · {staff.delivery_tasks} delivery
                      {staff.pending_reviews > 0 ? ` · ${staff.pending_reviews} pending` : ''}
                    </span>
                  </div>

                  <div className="hof-ov-score-col">
                    <div className="hof-ov-score-head">
                      <span>Live score</span>
                      <strong>{score.toFixed(2)}%</strong>
                    </div>
                    <div className="hof-ov-bar-track">
                      <span className={`hof-ov-bar-fill ${scoreTone(score)}`} style={{ width: `${score}%` }} />
                    </div>
                  </div>

                  <div className="hof-ov-row-actions">
                    <button type="button" className="btn btn-secondary btn-small" onClick={() => onNavigate('team', staff.user_id)}>
                      View tasks <ArrowRight size={13} />
                    </button>
                    {canScorecard && (
                      <button type="button" className="text-button" onClick={() => onOpenScorecard({ id: staff.user_id, name: staff.name })}>
                        <FileDown size={14} /> PDF
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* ── Quick Navigation Dock ───────────────────────────────── */}
      <section className="hof-ov-dock" aria-label="Quick workspace navigation">
        <button type="button" className="hof-ov-dock-card" onClick={() => onNavigate('own')}>
          <div className="hof-ov-dock-left">
            <span className="hof-ov-kpi-icon is-crimson"><UserCheck size={18} /></span>
            <div>
              <strong>My work</strong>
              <small>{ownCount > 0 ? `${ownCount} assigned items` : 'Planned tasks & extra work'}</small>
            </div>
          </div>
          <ArrowRight size={16} />
        </button>

        <button type="button" className="hof-ov-dock-card" onClick={() => onNavigate('reviews')}>
          <div className="hof-ov-dock-left">
            <span className={`hof-ov-kpi-icon ${deptPendingReviews > 0 ? 'is-amber' : 'is-green'}`}><CheckCircle2 size={18} /></span>
            <div>
              <strong>Task reviews</strong>
              <small>{deptPendingReviews > 0 ? `${deptPendingReviews} awaiting your approval` : 'Review & approve team work'}</small>
            </div>
          </div>
          <ArrowRight size={16} />
        </button>

        <button type="button" className="hof-ov-dock-card" onClick={() => onNavigate('team')}>
          <div className="hof-ov-dock-left">
            <span className="hof-ov-kpi-icon is-blue"><Users size={18} /></span>
            <div>
              <strong>Department work</strong>
              <small>{deptStaff.length} staff · {deptTotalTasks} tracked tasks</small>
            </div>
          </div>
          <ArrowRight size={16} />
        </button>
      </section>
    </div>
  );
}
