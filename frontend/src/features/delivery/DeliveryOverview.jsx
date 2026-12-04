import { useMemo, useState } from 'react';
import {
  ArrowRight, Building2, CalendarDays, CheckCircle2, ChevronDown, ChevronRight,
  ClipboardList, FileDown, Network, RefreshCw, Search, Target, TrendingUp, Users, X,
} from 'lucide-react';
import Timeliness from '../../components/Timeliness.jsx';
import WorkFocus from '../../components/WorkFocus.jsx';
import { Avatar, Empty, RouteLink } from '../../components/ui.jsx';
import { workspacePath } from '../../app/workspaceRoutes.js';
import './delivery-overview.css';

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

export default function DeliveryOverview({
  session,
  departments,
  year,
  years,
  onYearChange,
  personalYear,
  personalScore,
  tasks,
  myOpCount,
  myDelCount,
  delegatedActivities,
  reviews,
  showTeam,
  teamSummary,
  teamTasks,
  teamOpCount,
  teamDelCount,
  teamPendingCount,
  teamCompletedCount,
  teamAvgScore,
  focusItems,
  canScorecard,
  loading,
  onRefresh,
  onNavigate,
  onOpenScorecard,
  orgChart,
  orgChartOpen,
  onToggleOrgChart,
}) {
  const [barFilter, setBarFilter] = useState('all');
  const [teamSearch, setTeamSearch] = useState('');
  const [teamSort, setTeamSort] = useState('score_desc');

  const hasTeam = showTeam && teamSummary.length > 0;
  const myCompletedCount = useMemo(
    () => tasks.filter(t => Number(t.confirmed_progress || 0) >= 100).length,
    [tasks]
  );
  const myCompletedPct = tasks.length > 0 ? Math.round((myCompletedCount / tasks.length) * 100) : 0;
  const myNeedsActionCount = useMemo(
    () => tasks.filter(t => t.status === 'needs_changes' || t.status === 'submitted').length,
    [tasks]
  );
  const myKpaCount = useMemo(() => {
    if (personalScore?.responsibility_count) return personalScore.responsibility_count;
    return new Set(tasks.map(t => t.parent?.kpa_title || t.parent?.kpi_title || t.parent?.activity).filter(Boolean)).size;
  }, [personalScore, tasks]);

  // Hero Radial Gauge math (r = 36, C = 226.19)
  const usePersonalGauge = Boolean(personalScore);
  const gaugeHasValue = usePersonalGauge ? Boolean(personalScore?.current) : hasTeam;
  const gaugeRaw = usePersonalGauge
    ? (personalScore?.current ? Number(personalScore.confirmed_completion || 0) : 0)
    : (hasTeam ? Number(teamAvgScore || 0) : 0);
  const gaugeVal = Math.min(100, Math.max(0, gaugeRaw));
  const gaugeR = 36;
  const gaugeC = 2 * Math.PI * gaugeR;
  const gaugeOffset = gaugeC - (gaugeVal / 100) * gaugeC;

  // Group personal tasks by KPA for employees without a team
  const kpaBreakdown = useMemo(() => {
    if (hasTeam) return [];
    const byKpa = new Map();
    for (const task of tasks) {
      const label = task.parent?.kpa_title || task.parent?.kpi_title || task.parent?.activity || 'Assigned tasks';
      const category = task.parent?.kpa_category || 'Performance KPA';
      if (!byKpa.has(label)) {
        byKpa.set(label, { label, category, count: 0, confirmedSum: 0, reportedSum: 0 });
      }
      const bucket = byKpa.get(label);
      bucket.count += 1;
      bucket.confirmedSum += Number(task.confirmed_progress || 0);
      bucket.reportedSum += Number(task.reported_progress || 0);
    }
    return [...byKpa.values()]
      .map(item => ({
        ...item,
        confirmed: item.count ? Number((item.confirmedSum / item.count).toFixed(1)) : 0,
        reported: item.count ? Number((item.reportedSum / item.count).toFixed(1)) : 0,
      }))
      .sort((a, b) => (b.confirmed - a.confirmed) || a.label.localeCompare(b.label));
  }, [hasTeam, tasks]);

  const rankedTeam = useMemo(
    () => [...teamSummary].sort((a, b) => (b.liveScore - a.liveScore) || a.name.localeCompare(b.name)),
    [teamSummary]
  );

  const barRows = useMemo(() => {
    if (hasTeam) {
      return rankedTeam.filter(member => {
        if (barFilter === 'ontrack') return member.liveScore >= 80;
        if (barFilter === 'attention') return member.liveScore < 50;
        return true;
      }).slice(0, 10);
    }
    return kpaBreakdown.filter(kpa => {
      if (barFilter === 'ontrack') return kpa.confirmed >= 80;
      if (barFilter === 'attention') return kpa.confirmed < 50;
      return true;
    }).slice(0, 10);
  }, [hasTeam, rankedTeam, kpaBreakdown, barFilter]);

  // Donut segments: Team health tiers for managers, Task health for employees
  const donutMeta = useMemo(() => {
    if (hasTeam) {
      let onTrack = 0;
      let inProgress = 0;
      let needsFocus = 0;
      for (const s of teamSummary) {
        if (s.liveScore >= 80) onTrack += 1;
        else if (s.liveScore >= 50) inProgress += 1;
        else needsFocus += 1;
      }
      return {
        total: teamSummary.length,
        centerLabel: 'staff',
        items: [
          { key: 'onTrack', label: 'On track (80%+)', count: onTrack, color: '#10b981' },
          { key: 'inProgress', label: 'In progress (50–79%)', count: inProgress, color: '#3b82f6' },
          { key: 'needsFocus', label: 'Needs focus (<50%)', count: needsFocus, color: '#f59e0b' },
        ],
      };
    }
    const confirmed = myCompletedCount;
    const inReviewOrChanges = myNeedsActionCount;
    const active = Math.max(0, tasks.length - confirmed - inReviewOrChanges);
    return {
      total: tasks.length,
      centerLabel: 'tasks',
      items: [
        { key: 'confirmed', label: 'Confirmed at 100%', count: confirmed, color: '#10b981' },
        { key: 'active', label: 'In progress', count: active, color: '#3b82f6' },
        { key: 'attention', label: 'Review / changes', count: inReviewOrChanges, color: '#f59e0b' },
      ],
    };
  }, [hasTeam, teamSummary, tasks.length, myCompletedCount, myNeedsActionCount]);

  const donutR = 50;
  const donutC = 2 * Math.PI * donutR;
  const donutSegments = useMemo(() => {
    if (!donutMeta.total) return [];
    let offset = 0;
    return donutMeta.items.filter(i => i.count > 0).map(item => {
      const len = (item.count / donutMeta.total) * donutC;
      const seg = { ...item, len, offset };
      offset += len;
      return seg;
    });
  }, [donutMeta, donutC]);

  const mixTotal = hasTeam ? teamTasks.length : tasks.length;
  const mixOp = hasTeam ? teamOpCount : myOpCount;
  const mixDel = hasTeam ? teamDelCount : myDelCount;
  const mixOpPct = mixTotal > 0 ? Math.round((mixOp / mixTotal) * 100) : 0;
  const mixDelPct = mixTotal > 0 ? Math.max(0, 100 - mixOpPct) : 0;

  const filteredTeam = useMemo(() => {
    const term = teamSearch.trim().toLowerCase();
    const list = rankedTeam.map((member, index) => ({ ...member, rank: index + 1 })).filter(member => {
      if (!term) return true;
      return [member.name, member.employee_number, member.designation].some(v => String(v || '').toLowerCase().includes(term));
    });
    const sorted = [...list];
    sorted.sort((a, b) => {
      if (teamSort === 'score_asc') return (a.liveScore - b.liveScore) || a.name.localeCompare(b.name);
      if (teamSort === 'tasks_desc') return (b.total - a.total) || (b.liveScore - a.liveScore);
      if (teamSort === 'name_asc') return a.name.localeCompare(b.name);
      return (b.liveScore - a.liveScore) || a.name.localeCompare(b.name);
    });
    return sorted;
  }, [rankedTeam, teamSearch, teamSort]);

  const dockItems = [
    ['tasks', 'My work', tasks.length ? `${tasks.length} tasks · ${myOpCount} op / ${myDelCount} del` : 'No personal tasks yet', 'Update progress and submit completed work.', ClipboardList],
    ...(showTeam ? [['team', 'Team progress', `${teamSummary.length} people · ${teamTasks.length} tasks`, 'Inspect team tasks, give marks, or deduct marks.', Users]] : []),
    ...(showTeam ? [['reviews', 'Needs my review', `${reviews.length} awaiting review${teamPendingCount > reviews.length ? ` (${teamPendingCount} in team)` : ''}`, 'Approve submitted work and award marks.', CheckCircle2]] : []),
    ...(delegatedActivities.length > 0 ? [['activities', 'Assigned activities', `${delegatedActivities.length} activit${delegatedActivities.length === 1 ? 'y' : 'ies'} in scope`, 'Set task owners, deadlines, and weights.', Target]] : []),
  ];

  const singleDept = departments.length === 1 ? departments[0].name : null;

  return (
    <div className="del-ov">
      {/* ── Executive Command Hero ─────────────────────────────── */}
      <section className="del-ov-hero" aria-label="Personal performance overview">
        <div className="del-ov-hero-grid">
          <div className="del-ov-hero-left">
            <div className="del-ov-eyebrow-row">
              <span className="del-ov-eyebrow">
                <span className="del-ov-eyebrow-dot" />
                {hasTeam ? 'CPSTL · Personal & Team Command' : 'CPSTL · Personal Performance Overview'}
              </span>
              {singleDept && <span className="del-ov-pill"><Building2 size={12} />{singleDept}</span>}
              <span className="del-ov-pill"><CalendarDays size={12} />{year === 'all' ? (personalYear || 'All years') : year}</span>
            </div>

            <h1>{session?.name || 'Performance Overview'}</h1>
            <p className="del-ov-hero-sub">
              {hasTeam
                ? `Tracking ${tasks.length} personal task${tasks.length === 1 ? '' : 's'} across ${myKpaCount} KPA${myKpaCount === 1 ? '' : 's'}, plus ${teamSummary.length} reporting staff member${teamSummary.length === 1 ? '' : 's'} (${teamTasks.length} team tasks).`
                : `Tracking ${tasks.length} active task${tasks.length === 1 ? '' : 's'} across ${myKpaCount} KPA${myKpaCount === 1 ? '' : 's'} — each confirmed task contributes independently to your live score.`}
            </p>

            {personalScore && (
              <div className="del-ov-timeliness-wrap">
                <Timeliness value={personalScore.timeliness} compact />
              </div>
            )}

            <div className="del-ov-controls">
              <select className="del-ov-scope-select" aria-label="Delivery year" value={year} onChange={e => onYearChange(e.target.value)}>
                <option value="all">All years</option>
                {years.map(value => <option key={value} value={value}>{value}</option>)}
              </select>

              {canScorecard && (
                <button type="button" className="del-ov-hero-btn" onClick={() => onOpenScorecard({ id: session.id, name: session.name })}>
                  <FileDown size={14} />Scorecard PDF
                </button>
              )}

              <button type="button" className="del-ov-hero-btn" disabled={loading} onClick={onRefresh}>
                <RefreshCw size={14} className={loading ? 'spin' : ''} />Refresh
              </button>

              {reviews.length > 0 ? (
                <button type="button" className="del-ov-hero-btn is-primary" onClick={() => onNavigate('reviews')}>
                  <CheckCircle2 size={14} />Review pending ({reviews.length})<ArrowRight size={14} />
                </button>
              ) : (
                <button type="button" className="del-ov-hero-btn is-primary" onClick={() => onNavigate('tasks')}>
                  <ClipboardList size={14} />Open my work<ArrowRight size={14} />
                </button>
              )}
            </div>
          </div>

          <div className="del-ov-gauge-card" aria-label="Overall completion gauge">
            <div className="del-ov-gauge-ring">
              <svg viewBox="0 0 92 92" aria-hidden="true">
                <circle className="del-ov-gauge-track" cx="46" cy="46" r={gaugeR} />
                <circle
                  className="del-ov-gauge-fill"
                  cx="46"
                  cy="46"
                  r={gaugeR}
                  stroke={gaugeStroke(gaugeVal)}
                  strokeDasharray={gaugeC}
                  strokeDashoffset={gaugeHasValue ? gaugeOffset : gaugeC}
                />
              </svg>
              <div className="del-ov-gauge-center">
                <strong>{gaugeHasValue ? `${Number(gaugeVal.toFixed(1))}%` : '—'}</strong>
                <span>{usePersonalGauge ? 'My score' : 'Team avg'}</span>
              </div>
            </div>

            <div className="del-ov-gauge-meta">
              <small>{usePersonalGauge ? `My overall completion · ${personalYear || ''}` : 'Team live average'}</small>
              <strong>{gaugeHasValue ? `${Number(gaugeVal.toFixed(2))}%` : 'Pending setup'}</strong>
              <span>
                {usePersonalGauge
                  ? (personalScore?.current ? `Confirmed across ${myKpaCount} KPA${myKpaCount === 1 ? '' : 's'} · independent plan` : 'Allocation needs attention')
                  : `${teamSummary.length} staff · ${teamCompletedCount} tasks at 100%`}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* ── 4-Card Clickable Bento Metric Strip ────────────────── */}
      <section className="del-ov-bento" aria-label="Performance metrics">
        <button type="button" className="del-ov-kpi" onClick={() => onNavigate('tasks')}>
          <div className="del-ov-kpi-head">
            <span>My active tasks</span>
            <span className="del-ov-kpi-icon is-blue"><ClipboardList size={17} /></span>
          </div>
          <div className="del-ov-kpi-value">{tasks.length}</div>
          <div className="del-ov-kpi-bar is-blue"><span style={{ width: `${tasks.length ? Math.max(8, myCompletedPct) : 0}%` }} /></div>
          <span className="del-ov-kpi-sub">{myOpCount} operational · {myDelCount} delivery ({myKpaCount} KPAs)</span>
        </button>

        <button type="button" className="del-ov-kpi" onClick={() => onNavigate('tasks')}>
          <div className="del-ov-kpi-head">
            <span>Confirmed at 100%</span>
            <span className="del-ov-kpi-icon is-emerald"><CheckCircle2 size={17} /></span>
          </div>
          <div className="del-ov-kpi-value">{myCompletedCount}</div>
          <div className="del-ov-kpi-bar is-emerald"><span style={{ width: `${myCompletedPct}%` }} /></div>
          <span className="del-ov-kpi-sub">{myCompletedPct}% of my tasks verified complete</span>
        </button>

        {hasTeam ? (
          <>
            <button type="button" className="del-ov-kpi" onClick={() => onNavigate('team')}>
              <div className="del-ov-kpi-head">
                <span>My team average</span>
                <span className="del-ov-kpi-icon is-violet"><Users size={17} /></span>
              </div>
              <div className="del-ov-kpi-value">{teamAvgScore}%</div>
              <div className="del-ov-kpi-bar is-violet"><span style={{ width: `${Math.min(100, Math.max(0, teamAvgScore))}%` }} /></div>
              <span className="del-ov-kpi-sub">{teamSummary.length} staff · {teamTasks.length} active team tasks</span>
            </button>

            <button type="button" className="del-ov-kpi" onClick={() => onNavigate('reviews')}>
              <div className="del-ov-kpi-head">
                <span>Awaiting my review</span>
                <span className="del-ov-kpi-icon is-amber"><Target size={17} /></span>
              </div>
              <div className="del-ov-kpi-value">{String(reviews.length).padStart(2, '0')}</div>
              <div className="del-ov-kpi-bar is-amber"><span style={{ width: `${reviews.length > 0 ? Math.min(100, reviews.length * 15) : 0}%` }} /></div>
              <span className="del-ov-kpi-sub">{reviews.length > 0 ? 'Submissions waiting for your marks' : `${teamCompletedCount} team tasks at 100%`}</span>
            </button>
          </>
        ) : (
          <>
            <button type="button" className="del-ov-kpi" onClick={() => onNavigate('tasks')}>
              <div className="del-ov-kpi-head">
                <span>Personal allocation</span>
                <span className="del-ov-kpi-icon is-violet"><Target size={17} /></span>
              </div>
              <div className="del-ov-kpi-value">100%</div>
              <div className="del-ov-kpi-bar is-violet"><span style={{ width: '100%' }} /></div>
              <span className="del-ov-kpi-sub">{myKpaCount} KPA{myKpaCount === 1 ? '' : 's'} · independent scorecard weight</span>
            </button>

            <button type="button" className="del-ov-kpi" onClick={() => onNavigate('tasks')}>
              <div className="del-ov-kpi-head">
                <span>Review / needs action</span>
                <span className="del-ov-kpi-icon is-amber"><TrendingUp size={17} /></span>
              </div>
              <div className="del-ov-kpi-value">{String(myNeedsActionCount).padStart(2, '0')}</div>
              <div className="del-ov-kpi-bar is-amber"><span style={{ width: `${tasks.length ? Math.round((myNeedsActionCount / tasks.length) * 100) : 0}%` }} /></div>
              <span className="del-ov-kpi-sub">{myNeedsActionCount > 0 ? 'Submitted or changes requested' : 'No blocked submissions'}</span>
            </button>
          </>
        )}
      </section>

      {/* ── 2-Column Interactive Visual Analytics ──────────────── */}
      {(hasTeam || tasks.length > 0) && (
        <section className="del-ov-analytics" aria-label="Performance analytics">
          <article className="del-ov-card">
            <div className="del-ov-card-head">
              <div>
                <h2><TrendingUp size={17} />{hasTeam ? 'Team score comparison' : 'My KPA progress breakdown'}</h2>
                <p>{hasTeam ? 'Click a team member to inspect their tasks or adjust marks' : 'Confirmed progress (solid) vs reported progress across your KPAs'}</p>
              </div>
              <div className="del-ov-pills" role="tablist" aria-label="Filter chart">
                {[
                  ['all', 'All'],
                  ['ontrack', 'On track 80%+'],
                  ['attention', 'Needs focus <50%'],
                ].map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={barFilter === key}
                    className={`del-ov-pill-btn ${barFilter === key ? 'is-active' : ''}`}
                    onClick={() => setBarFilter(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {!barRows.length ? (
              <Empty
                icon={Target}
                title="No items in this score tier"
                text="Switch to All to see every score in this scope."
              />
            ) : (
              <div className="del-ov-bars">
                {hasTeam
                  ? barRows.map(member => (
                      <button
                        key={member.id}
                        type="button"
                        className="del-ov-bar-row"
                        onClick={() => onNavigate('team', member.id)}
                      >
                        <span className="del-ov-bar-label">
                          <strong>{member.name}</strong>
                          <small>{member.employee_number ? `EPF ${member.employee_number}` : `${member.total} tasks`}{member.designation ? ` · ${member.designation}` : ''}</small>
                        </span>
                        <span className="del-ov-bar-track">
                          <span className="del-ov-bar-reported" style={{ width: `${Math.min(100, Math.max(0, member.avgReported))}%` }} />
                          <span className={`del-ov-bar-fill ${scoreTone(member.liveScore)}`} style={{ width: `${Math.min(100, Math.max(0, member.liveScore))}%` }} />
                        </span>
                        <span className="del-ov-bar-pct">{member.liveScore.toFixed(1)}%</span>
                      </button>
                    ))
                  : barRows.map(kpa => (
                      <button
                        key={kpa.label}
                        type="button"
                        className="del-ov-bar-row"
                        onClick={() => onNavigate('tasks')}
                      >
                        <span className="del-ov-bar-label">
                          <strong>{kpa.label}</strong>
                          <small>{kpa.category} · {kpa.count} task{kpa.count === 1 ? '' : 's'}</small>
                        </span>
                        <span className="del-ov-bar-track">
                          <span className="del-ov-bar-reported" style={{ width: `${Math.min(100, Math.max(0, kpa.reported))}%` }} />
                          <span className={`del-ov-bar-fill ${scoreTone(kpa.confirmed)}`} style={{ width: `${Math.min(100, Math.max(0, kpa.confirmed))}%` }} />
                        </span>
                        <span className="del-ov-bar-pct">{kpa.confirmed.toFixed(1)}%</span>
                      </button>
                    ))}
              </div>
            )}
          </article>

          <article className="del-ov-card">
            <div className="del-ov-card-head">
              <div>
                <h2><Target size={17} />{hasTeam ? 'Team performance health' : 'My task health & mix'}</h2>
                <p>{hasTeam ? 'Score tier distribution & work composition across your team' : 'Confirmed completion health and operational vs delivery mix'}</p>
              </div>
            </div>

            <div className="del-ov-donut-wrap">
              <div className="del-ov-donut">
                <svg viewBox="0 0 132 132" aria-hidden="true">
                  <circle cx="66" cy="66" r={donutR} fill="none" stroke="var(--theme-line, #e2e8f0)" strokeWidth="14" />
                  {donutSegments.map(seg => (
                    <circle
                      key={seg.key}
                      cx="66"
                      cy="66"
                      r={donutR}
                      fill="none"
                      stroke={seg.color}
                      strokeWidth="14"
                      strokeDasharray={`${seg.len} ${donutC - seg.len}`}
                      strokeDashoffset={-seg.offset}
                    />
                  ))}
                </svg>
                <div className="del-ov-donut-center">
                  <strong>{donutMeta.total}</strong>
                  <span>{donutMeta.centerLabel}</span>
                </div>
              </div>

              <div className="del-ov-legend">
                {donutMeta.items.map(item => (
                  <div className="del-ov-legend-item" key={item.key}>
                    <span className="del-ov-legend-label">
                      <span className="del-ov-dot" style={{ background: item.color }} />
                      {item.label}
                    </span>
                    <strong>{item.count}</strong>
                  </div>
                ))}
              </div>
            </div>

            <div className="del-ov-mix">
              <div className="del-ov-mix-head">
                <span>{hasTeam ? 'Team work mix' : 'My work mix'}</span>
                <span>{mixTotal} total tasks</span>
              </div>
              <div className="del-ov-mix-bar" role="img" aria-label={`${mixOpPct}% operational, ${mixDelPct}% delivery`}>
                {mixOp > 0 && <span className="del-ov-mix-op" style={{ width: `${mixOpPct}%` }} />}
                {mixDel > 0 && <span className="del-ov-mix-del" style={{ width: `${mixDelPct}%` }} />}
              </div>
              <div className="del-ov-mix-foot">
                <span><strong style={{ color: 'var(--theme-green, #0f766e)' }}>{mixOp}</strong> operational / SLA ({mixOpPct}%)</span>
                <span><strong style={{ color: 'var(--theme-ink, #2563eb)' }}>{mixDel}</strong> delivery ({mixDelPct}%)</span>
              </div>
            </div>
          </article>
        </section>
      )}

      {/* ── Priority Focus / Reviews Needed ───────────────────── */}
      {(reviews.length > 0 || !showTeam) && (
        <WorkFocus
          items={showTeam ? focusItems.filter(item => item.id.startsWith('review-') || item.status === 'Changes requested') : focusItems}
          subtitle={showTeam ? 'Submissions awaiting your review and items needing changes' : 'Review requests, changes needed, and your upcoming delivery deadlines'}
        />
      )}

      {/* ── Ranked Team Performance Leaderboard ───────────────── */}
      {hasTeam && (
        <section className="del-ov-card" aria-label="My team performance">
          <div className="del-ov-card-head">
            <div>
              <h2>
                <Users size={17} />My team performance
                <span className="count-label">{teamSummary.length} people · {teamTasks.length} tasks</span>
              </h2>
              <p>Inspect what each team member has done, review submissions to award marks, or deduct marks directly (each score stays independent)</p>
            </div>
            <button type="button" className="btn btn-primary btn-small" onClick={() => onNavigate('team')}>
              <Users size={15} />Open team progress<ArrowRight size={14} />
            </button>
          </div>

          <div className="del-ov-team-toolbar">
            <label className="del-ov-search">
              <Search size={15} />
              <input
                aria-label="Search team members"
                placeholder="Search by name, EPF number or designation…"
                value={teamSearch}
                onChange={e => setTeamSearch(e.target.value)}
              />
              {teamSearch && (
                <button type="button" className="del-ov-search-clear" aria-label="Clear search" onClick={() => setTeamSearch('')}>
                  <X size={13} />
                </button>
              )}
            </label>

            <select className="del-ov-sort" aria-label="Sort team leaderboard" value={teamSort} onChange={e => setTeamSort(e.target.value)}>
              <option value="score_desc">Highest score first</option>
              <option value="score_asc">Lowest score first</option>
              <option value="tasks_desc">Most tasks first</option>
              <option value="name_asc">Name (A–Z)</option>
            </select>
          </div>

          {!filteredTeam.length ? (
            <Empty icon={Users} title="No matching team members" text="Try clearing or adjusting your search query." />
          ) : (
            <div className="del-ov-staff-list">
              {filteredTeam.map(member => (
                <article className="del-ov-staff-row" key={member.id}>
                  <span className={`del-ov-rank ${member.rank <= 3 ? `is-top-${member.rank}` : ''}`}>#{member.rank}</span>

                  <div className="del-ov-staff-id">
                    <Avatar name={member.name} src={member.avatar_url} />
                    <div>
                      <strong>{member.name}</strong>
                      <small>{member.employee_number ? `EPF ${member.employee_number}` : 'Team member'}{member.designation ? ` · ${member.designation}` : ''}</small>
                    </div>
                  </div>

                  <div className="del-ov-staff-meta">
                    <strong>{member.total} task{member.total === 1 ? '' : 's'}</strong>
                    <small>{member.operational} op · {member.delivery} del{member.pending > 0 ? ` · ${member.pending} pending` : ''}</small>
                  </div>

                  <div className="del-ov-staff-score">
                    <div className="del-ov-staff-score-head">
                      <span>Live score</span>
                      <strong>{member.liveScore.toFixed(2)}%</strong>
                    </div>
                    <div className="del-ov-bar-track">
                      <span className={`del-ov-bar-fill ${scoreTone(member.liveScore)}`} style={{ width: `${Math.min(100, Math.max(0, member.liveScore))}%` }} />
                    </div>
                  </div>

                  <div className="del-ov-staff-actions">
                    <button type="button" className="btn btn-secondary btn-small" onClick={() => onNavigate('team', member.id)}>
                      View tasks<ArrowRight size={13} />
                    </button>
                    {canScorecard && (
                      <button type="button" className="text-button" onClick={() => onOpenScorecard({ id: member.id, name: member.name })}>
                        <FileDown size={14} />PDF
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {/* ── Reporting Connections Org Chart Toggle ────────────── */}
      <section className="del-ov-org-card" aria-label="Reporting connections">
        <button type="button" className="del-ov-org-toggle" aria-expanded={orgChartOpen} onClick={onToggleOrgChart}>
          <span className="del-ov-org-left">
            <span className="del-ov-org-icon"><Network size={18} /></span>
            <span>
              <strong>My reporting connections</strong>
              <small>Explore your team, designations, and reporting hierarchy</small>
            </span>
          </span>
          {orgChartOpen ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
        </button>
        {orgChartOpen && <div className="del-ov-org-body">{orgChart}</div>}
      </section>

      {/* ── Quick Navigation Dock ─────────────────────────────── */}
      <section className="del-ov-dock" aria-label="Quick navigation">
        {dockItems.map(([key, title, count, description, Icon]) => (
          <RouteLink key={key} className="del-ov-dock-item" href={workspacePath('delivery', key)} onNavigate={() => onNavigate(key)}>
            <span className="del-ov-dock-icon"><Icon size={20} /></span>
            <div className="del-ov-dock-copy">
              <small>{count}</small>
              <strong>{title}</strong>
              <p>{description}</p>
            </div>
            <ArrowRight size={17} className="del-ov-dock-arrow" />
          </RouteLink>
        ))}
      </section>
    </div>
  );
}
