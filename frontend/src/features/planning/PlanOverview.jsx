import { useMemo, useState } from 'react';
import {
  ArrowRight, Building2, Copy, FileSpreadsheet, FolderTree, Network, Plus, Target, X,
} from 'lucide-react';
import { Avatar, Empty } from '../../components/ui.jsx';
import './plan-overview.css';

const sameId = (a, b) => String(a) === String(b);

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

export default function PlanOverview({
  session,
  data,
  editor,
  years,
  onNavigate,
  onOpenPlan,
  onCreatePlan,
  onClonePlan,
  onOpenSummary,
  orgChart,
}) {
  const [selectedYear, setSelectedYear] = useState('all');
  const [showOrgChart, setShowOrgChart] = useState(false);

  const ownerMap = useMemo(() => {
    const map = new Map();
    (data.owners || []).forEach(o => map.set(String(o.id), o));
    return map;
  }, [data.owners]);

  const plans = useMemo(() => (data.plans || []).filter(
    p => selectedYear === 'all' || String(p.year) === String(selectedYear),
  ), [data.plans, selectedYear]);

  const stats = useMemo(() => {
    const published = plans.filter(p => p.status === 'published');
    const drafts = plans.filter(p => p.status !== 'published');
    const complete100 = plans.filter(p => Math.abs(Number(p.weight_total || 0) - 1) < 0.001);
    const draftReady = drafts.filter(p => Math.abs(Number(p.weight_total || 0) - 1) < 0.001);
    const draftIncomplete = drafts.length - draftReady.length;
    const totalKpas = plans.reduce((s, p) => s + Number(p.kpa_count || 0), 0);
    const totalKpis = plans.reduce((s, p) => s + Number(p.kpi_count || 0), 0);
    const totalActivities = plans.reduce((s, p) => s + Number(p.activity_count || 0), 0);
    const uniquePlannedOwners = new Set(plans.map(p => String(p.owner_id))).size;
    const eligibleOwners = (data.owners || []).length;
    const publishedPct = plans.length ? Math.round((published.length / plans.length) * 100) : 0;
    const completePct = plans.length ? Math.round((complete100.length / plans.length) * 100) : 0;
    const coveragePct = eligibleOwners ? Math.round((uniquePlannedOwners / eligibleOwners) * 100) : 0;

    return {
      total: plans.length,
      publishedCount: published.length,
      draftCount: drafts.length,
      completeCount: complete100.length,
      incompleteCount: plans.length - complete100.length,
      draftReadyCount: draftReady.length,
      draftIncompleteCount: draftIncomplete,
      totalKpas,
      totalKpis,
      totalActivities,
      uniquePlannedOwners,
      eligibleOwners,
      publishedPct,
      completePct,
      coveragePct,
    };
  }, [plans, data.owners]);

  // Top plans ranked by KPI + Activity load
  const ownerBars = useMemo(() => {
    const palette = ['#c5120c', '#1e3a5f', '#2b6cb0', '#2f855a', '#b7791f', '#6b46c1', '#0d9488'];
    return [...plans]
      .sort((a, b) => (b.kpi_count + b.activity_count) - (a.kpi_count + a.activity_count) || a.code.localeCompare(b.code))
      .slice(0, 7)
      .map((plan, idx) => {
        const owner = ownerMap.get(String(plan.owner_id));
        return {
          plan,
          owner,
          load: Number(plan.kpi_count || 0) + Number(plan.activity_count || 0),
          color: palette[idx % palette.length],
        };
      });
  }, [plans, ownerMap]);

  const maxLoad = Math.max(1, ...ownerBars.map(b => b.load));

  // Publication & Allocation Donut
  const donut = useMemo(() => {
    const total = Math.max(1, stats.total);
    const circumference = 2 * Math.PI * 48;
    const segments = [
      { key: 'published', label: 'Published (Live)', count: stats.publishedCount, color: '#10b981' },
      { key: 'draft_ready', label: 'Draft (100% ready)', count: stats.draftReadyCount, color: '#0ea5e9' },
      { key: 'draft_wip', label: 'Draft (In progress)', count: stats.draftIncompleteCount, color: '#f59e0b' },
    ];
    let offset = 0;
    return {
      circumference,
      segments: segments.map(seg => {
        const length = seg.count > 0 ? Math.max(7, (seg.count / total) * circumference) : 0;
        const currentOffset = offset;
        offset += length;
        return { ...seg, length, offset: currentOffset };
      }),
    };
  }, [stats]);

  const activeCycle = selectedYear === 'all' ? (years[0] || new Date().getFullYear()) : selectedYear;

  return (
    <div className="plan-ov">
      {/* Executive CPSTL Planning Hero Banner */}
      <section className="plan-ov-hero" aria-label="Planning overview header">
        <div className="plan-ov-hero-copy">
          <div className="bento-hero-eyebrow">
            <span className="bento-hero-dot" aria-hidden="true" />
            {editor ? `Performance Planning · ${activeCycle} Cycle` : `My Performance Plans · ${activeCycle}`}
          </div>
          <h1>{greeting()}, {session.name}</h1>
          <p>
            {stats.publishedCount} published &amp; {stats.draftCount} draft plan{stats.draftCount === 1 ? '' : 's'} ·{' '}
            {stats.totalKpis} KPIs and {stats.totalActivities} activities defined
          </p>
          {editor && data.department_scoped && data.departments.length > 0 && (
            <div className="plan-ov-scope-pills">
              {data.departments.map(dept => (
                <span className="plan-ov-scope-pill" key={dept.id}>
                  <Building2 size={12} /> {dept.name}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="plan-ov-hero-actions">
          {years.length > 1 && (
            <select
              className="plan-ov-year-select"
              aria-label="Filter overview by year"
              value={selectedYear}
              onChange={e => setSelectedYear(e.target.value)}
            >
              <option value="all">All years</option>
              {years.map(y => <option key={y} value={String(y)}>{y}</option>)}
            </select>
          )}
          {editor && (
            <button type="button" className="bento-hero-btn is-primary" onClick={onCreatePlan}>
              <Plus size={16} /> Create plan
            </button>
          )}
          {editor && data.departments.length > 0 && (
            <button type="button" className="bento-hero-btn" onClick={onOpenSummary}>
              <FileSpreadsheet size={15} /> Dept summary &amp; freeze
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
        </div>
      </section>

      {/* Optional On-Demand Organization Chart */}
      {showOrgChart && (
        <section className="bento-org-panel" aria-label="Organization reporting chart">
          <div className="bento-org-header">
            <strong>Organization reporting chart</strong>
            <button type="button" className="icon-button" aria-label="Close organization chart" onClick={() => setShowOrgChart(false)}>
              <X size={18} />
            </button>
          </div>
          <div className="bento-org-body">{orgChart}</div>
        </section>
      )}

      {/* Row 1: 4 Upgraded Planning KPI Cards */}
      <section className="bento-kpis" aria-label="Planning summary">
        <button type="button" className="bento-kpi" onClick={() => onNavigate('plans')}>
          <div className="bento-kpi-top">
            <span>{editor ? 'Personal Plans' : 'Published Plans'}</span>
            <span className="bento-pill is-green">{stats.publishedPct}% Published</span>
          </div>
          <div className="bento-kpi-value">{stats.total}</div>
          <div className="bento-progress">
            <span className="is-green" style={{ width: `${stats.publishedPct}%` }} />
          </div>
          <div className="bento-kpi-foot">
            {stats.publishedCount} published · {stats.draftCount} draft{stats.draftCount === 1 ? '' : 's'}
          </div>
        </button>

        <button type="button" className="bento-kpi" onClick={() => onNavigate('plans')}>
          <div className="bento-kpi-top">
            <span>100% Allocation Ready</span>
            <span className={`bento-pill ${stats.incompleteCount === 0 ? 'is-blue' : 'is-amber'}`}>
              {stats.completePct}%
            </span>
          </div>
          <div className="bento-kpi-value">
            {stats.completeCount}
            <small>/ {stats.total}</small>
          </div>
          <div className="bento-progress">
            <span className={stats.incompleteCount === 0 ? 'is-blue' : 'is-amber'} style={{ width: `${stats.completePct}%` }} />
          </div>
          <div className="bento-kpi-foot">
            {stats.incompleteCount === 0 ? 'All plans balanced to 100%' : `${stats.incompleteCount} plan${stats.incompleteCount > 1 ? 's' : ''} incomplete`}
          </div>
        </button>

        <button type="button" className="bento-kpi" onClick={() => onNavigate('plans')}>
          <div className="bento-kpi-top">
            <span>KPI Definitions</span>
            <span className="bento-pill is-purple">{stats.totalKpas} KPAs</span>
          </div>
          <div className="bento-kpi-value">{stats.totalKpis.toLocaleString()}</div>
          <div className="bento-progress">
            <span className="is-purple" style={{ width: stats.totalKpis ? '100%' : '0%' }} />
          </div>
          <div className="bento-kpi-foot">
            {stats.totalActivities.toLocaleString()} supporting activit{stats.totalActivities === 1 ? 'y' : 'ies'}
          </div>
        </button>

        <button type="button" className="bento-kpi" onClick={() => onNavigate('plans')}>
          <div className="bento-kpi-top">
            <span>{editor ? 'Staff Plan Coverage' : 'Plan Scope'}</span>
            <span className={`bento-pill ${stats.coveragePct >= 50 ? 'is-green' : 'is-amber'}`}>
              {stats.coveragePct}%
            </span>
          </div>
          <div className="bento-kpi-value">
            {stats.uniquePlannedOwners}
            {editor && <small>/ {stats.eligibleOwners}</small>}
          </div>
          <div className="bento-progress">
            <span className={stats.coveragePct >= 50 ? 'is-green' : 'is-amber'} style={{ width: `${Math.min(100, stats.coveragePct)}%` }} />
          </div>
          <div className="bento-kpi-foot">
            {editor
              ? `${Math.max(0, stats.eligibleOwners - stats.uniquePlannedOwners)} staff without a plan in scope`
              : `${data.departments.length} department${data.departments.length === 1 ? '' : 's'} linked`}
          </div>
        </button>
      </section>

      {/* Row 2: Live Charts (Always Visible — 7 + 5 Bento Grid) */}
      <div className="bento-row">
        <section className="bento-card">
          <div className="bento-card-head">
            <div>
              <h2>KPI &amp; Activity Structure by Owner</h2>
              <p>Click any plan owner to open and edit their performance plan</p>
            </div>
            <span className="count-label">{plans.length} plans</span>
          </div>
          <div className="bento-card-body">
            {!ownerBars.length ? (
              <Empty
                icon={Target}
                title="No plans yet"
                text="Create a personal performance plan to see KPI and activity coverage here."
                action={editor ? <button type="button" className="btn btn-primary" onClick={onCreatePlan}><Plus size={15} /> Create first plan</button> : null}
              />
            ) : (
              <div className="bento-bars">
                {ownerBars.map(({ plan, owner, load, color }) => (
                  <button
                    key={plan.id}
                    type="button"
                    className="plan-ov-owner-row"
                    onClick={() => onOpenPlan(plan.id)}
                  >
                    <div className="plan-ov-owner-top">
                      <span className="plan-ov-owner-ident">
                        <Avatar name={owner?.name || plan.code} src={owner?.avatar_url} small />
                        <strong>{owner?.name || plan.title}</strong>
                        {owner?.employee_number && <span className="pdir-epf">{owner.employee_number}</span>}
                      </span>
                      <span className="plan-ov-owner-metrics">
                        {plan.kpi_count} KPIs
                        <small>· {plan.activity_count} activities</small>
                      </span>
                    </div>
                    <div className="bento-bar-track">
                      <div
                        className="bento-bar-fill"
                        style={{ width: `${Math.max(6, Math.round((load / maxLoad) * 100))}%`, background: color }}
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
              <h2>Publication &amp; Readiness Health</h2>
              <p>Status across personal plans in your scope</p>
            </div>
          </div>
          <div className="bento-card-body">
            <div className="bento-donut-wrap">
              <svg className="bento-donut-svg" viewBox="0 0 120 120" aria-label="Plan publication health chart">
                <circle cx="60" cy="60" r="48" fill="none" stroke="var(--theme-raised, #edf2f7)" strokeWidth="14" />
                {donut.segments.map(seg => seg.length > 0 && (
                  <circle
                    key={seg.key}
                    cx="60"
                    cy="60"
                    r="48"
                    fill="none"
                    stroke={seg.color}
                    strokeWidth="14"
                    strokeDasharray={`${seg.length} ${donut.circumference}`}
                    strokeDashoffset={-seg.offset}
                    transform="rotate(-90 60 60)"
                  />
                ))}
                <text x="60" y="57" textAnchor="middle" className="bento-donut-center-num">
                  {stats.publishedPct}%
                </text>
                <text x="60" y="72" textAnchor="middle" className="bento-donut-center-sub">
                  PUBLISHED
                </text>
              </svg>
              <div className="bento-legend">
                {donut.segments.map(seg => (
                  <div className="bento-legend-item" key={seg.key}>
                    <span className="bento-legend-label">
                      <span className="bento-legend-dot" style={{ background: seg.color }} />
                      {seg.label}
                    </span>
                    <strong>{seg.count}</strong>
                  </div>
                ))}
              </div>
            </div>
          </div>
          <div className="bento-card-foot">
            <span>{stats.totalKpas} total KPAs allocated</span>
            <button type="button" className="text-button" onClick={() => onNavigate('plans')}>
              Plans &amp; history <ArrowRight size={14} />
            </button>
          </div>
        </section>
      </div>

      {/* Row 3: Active Performance Plans Quick Deck */}
      <section className="bento-card">
        <div className="plan-ov-deck-head">
          <div>
            <h2>{editor ? 'Performance Plans Deck' : 'Your Performance Plans'}</h2>
            <p>Quick access to open, edit, or clone personal KPI plans</p>
          </div>
          <button type="button" className="text-button" onClick={() => onNavigate('plans')}>
            View all {plans.length} <ArrowRight size={14} />
          </button>
        </div>

        {!plans.length ? (
          <div className="bento-card-body">
            <Empty
              icon={FolderTree}
              title={editor ? 'Your next plan starts here' : 'No published plans yet'}
              text={editor ? 'Create a draft for a person, or clone an existing plan to start fast.' : 'Your plan editor will publish your agreed responsibilities here.'}
              action={editor ? <button type="button" className="btn btn-primary" onClick={onCreatePlan}><Plus size={15} /> Create plan</button> : null}
            />
          </div>
        ) : (
          <div className="plan-ov-deck">
            {plans.slice(0, 6).map(plan => {
              const owner = ownerMap.get(String(plan.owner_id));
              const allocPct = Math.round(Number(plan.weight_total || 0) * 100);
              const isPublished = plan.status === 'published';
              const ownerDepts = (data.departments || []).filter(dept =>
                (data.memberships || []).some(m => sameId(m.user_id, plan.owner_id) && sameId(m.department_id, dept.id)),
              );
              return (
                <article className={`plan-ov-card ${isPublished ? '' : 'is-draft'}`} key={plan.id}>
                  <div className="plan-ov-card-top">
                    <div className="plan-ov-card-owner">
                      <Avatar name={owner?.name || plan.code} src={owner?.avatar_url} />
                      <div className="plan-ov-card-owner-copy">
                        <strong title={owner?.name}>{owner?.name || 'Owner unavailable'}</strong>
                        <small>
                          {owner?.employee_number ? `EPF ${owner.employee_number}` : plan.code}
                          {ownerDepts[0] ? ` · ${ownerDepts[0].code || ownerDepts[0].name}` : ''}
                        </small>
                      </div>
                    </div>
                    <span className={`bento-pill ${isPublished ? 'is-green' : 'is-amber'}`}>
                      {isPublished ? 'Published' : 'Draft'}
                    </span>
                  </div>

                  <div className="plan-ov-card-title" title={plan.title}>
                    {plan.title}
                  </div>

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
                      <span
                        className={allocPct === 100 ? 'is-green' : 'is-amber'}
                        style={{ width: `${Math.min(100, allocPct)}%` }}
                      />
                    </div>
                  </div>

                  <div className="plan-ov-card-foot">
                    <button type="button" className="dept-card-link" onClick={() => onOpenPlan(plan.id)}>
                      Open plan <ArrowRight size={13} />
                    </button>
                    {editor && plan.can_edit !== false && onClonePlan && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-small"
                        title="Clone plan to another person or year"
                        onClick={() => onClonePlan(plan)}
                      >
                        <Copy size={13} /> Clone
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
