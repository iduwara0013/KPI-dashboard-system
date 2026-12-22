import DelegatedWork from './DelegatedWork.jsx';
import HofOverview from './HofOverview.jsx';
import { weightedTimeliness } from '../delivery/timeliness.js';
import Timeliness from '../../components/Timeliness.jsx';
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowRight, Building2, CheckCircle2, ChevronRight, ClipboardList, FileDown, FileSpreadsheet, FolderOpen, FolderTree, GitBranch, LayoutDashboard, Link2, LoaderCircle, LogOut, Menu, Monitor, Network, Pencil, Search, Target, UserCheck, Users, X } from 'lucide-react';
import { request } from '../../services/api.js';
import { InfoDetails, Avatar, Badge, Brand, Empty, ErrorBox, Field, Modal, RouteLink } from '../../components/ui.jsx';
import { ProfileAvatarButton } from '../../components/ProfilePhotoControl.jsx';
import WorkspaceSwitcher, { canFeature } from '../../components/WorkspaceSwitcher.jsx';
import './hof.css';
import PlanBreakdown from '../planning/PlanBreakdown.jsx';
import MixedAssignmentForm from '../delivery/MixedAssignmentForm.jsx';
import WorkFocus from '../../components/WorkFocus.jsx';
import { workspacePath } from '../../app/workspaceRoutes.js';

const ExtraWorkWorkspace = lazy(() => import('../delivery/ExtraWorkWorkspace.jsx'));
const OrganizationChart = lazy(() => import('../organization/OrganizationChart.jsx'));
const PersonalAllocationWorkspace = lazy(() => import('../allocations/PersonalAllocationWorkspace.jsx'));
const MonthlyKpiWorkspace = lazy(() => import('../kpi/MonthlyKpiWorkspace.jsx'));
const DeliveryWorkspace = lazy(() => import('../delivery/DeliveryWorkspace.jsx'));
const ScorecardModal = lazy(() => import('../scorecard/ScorecardModal.jsx'));
const IncidentWorkspace = lazy(() => import('../incidents/IncidentWorkspace.jsx'));
const EvaluationDocumentsWorkspace = lazy(() => import('../documents/EvaluationDocumentsWorkspace.jsx'));
const SourceDocumentUploadModal = lazy(() => import('../documents/SourceDocumentUploadModal.jsx'));
const DepartmentSummaryModal = lazy(() => import('../reports/DepartmentSummaryModal.jsx'));
const YoyAnalyticsPanel = lazy(() => import('../reports/YoyAnalyticsPanel.jsx'));
const KpiAlignmentModal = lazy(() => import('../alignment/KpiAlignmentModal.jsx'));
const KpiTraceModal = lazy(() => import('../alignment/KpiTraceModal.jsx'));

const same = (a, b) => String(a) === String(b);
const percent = value => `${Number((Number(value) * 100).toFixed(2))}%`;
const blank = { activities: [], managers: [], employees: [], kpis: [], team: [], department_members: [], department_overview: [], departments: [], retired_assignments: [] };
const viewFallback = <div className="content-loading"><LoaderCircle className="spin" /><p>Loading view…</p></div>;
const labelFor = row => !row.assignment ? 'Unassigned' : row.source_changed ? 'Plan changed' : !row.assignee_eligible ? 'Reassign needed' : Number(row.assignment.confirmed_progress) > 0 ? `${Number(row.assignment.confirmed_progress)}% approved` : Number(row.assignment.reported_progress) === 100 ? 'Reported 100%' : Number(row.assignment.reported_progress) > 0 ? 'In progress' : 'Assigned';

export default function HofWorkspace({ session, onSession, page, onPage, notificationTarget }) {
  const allocationGuard = useRef(null);
  const [data, setData] = useState(blank), [loading, setLoading] = useState(true), [error, setError] = useState(null);
  const [mobile, setMobile] = useState(false), [modal, setModal] = useState(null), [scorecard, setScorecard] = useState(null), [deptSummary, setDeptSummary] = useState(false), [sourceDocsTarget, setSourceDocsTarget] = useState(null);
  const [alignTarget, setAlignTarget] = useState(null), [traceTarget, setTraceTarget] = useState(null);
  const [chartOpen, setChartOpen] = useState(false), [focusPerson, setFocusPerson] = useState('all');
  const [query, setQuery] = useState(''), [year, setYear] = useState(''), [department, setDepartment] = useState('all'), [toast, setToast] = useState('');
  async function refresh() {
    try {
      const result = await request('/hof/workspace'); setData(result); setError(null);
      const availableYears = [...result.activities.map(row => row.year), ...(result.department_overview || []).map(row => row.year)].filter(Boolean);
      setYear(previous => previous || String(availableYears.length ? Math.max(...availableYears) : new Date().getFullYear()));
    } catch (err) { setError(err); if (err.status === 401) onSession(null); }
    finally { setLoading(false); }
  }
  useEffect(() => { refresh(); }, []);
  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(''), 5000); return () => clearTimeout(timer); }, [toast]);
  function navigate(next, personId = 'all') { const go = () => { setFocusPerson(personId ? String(personId) : 'all'); onPage(next); setQuery(''); setMobile(false); }; if (allocationGuard.current) allocationGuard.current(go); else go(); }
  async function logout() { try { await request('/logout', { method: 'POST' }); onSession(null); } catch (err) { setError(err); } }
  async function saved(message) { await refresh(); setModal(null); setToast(message); }
  const years = [...new Set([...data.activities.map(row => String(row.year)), ...(data.department_overview || []).map(row => String(row.year)), year].filter(Boolean))].sort().reverse();
  const scoped = useMemo(() => data.activities.filter(row => String(row.year) === year && (department === 'all' || same(row.department_id, department))), [data.activities, year, department]);
  const deptOverview = useMemo(() => (data.department_overview || []).filter(row => String(row.year) === year && (department === 'all' || same(row.department_id, department))), [data.department_overview, year, department]);
  const deptTotalTasks = deptOverview.reduce((sum, s) => sum + Number(s.total_tasks || 0), 0);
  const deptCompletedTasks = deptOverview.reduce((sum, s) => sum + Number(s.completed_tasks || 0), 0);
  const deptPendingReviews = deptOverview.reduce((sum, s) => sum + Number(s.pending_reviews || 0), 0);
  const deptOpTasks = deptOverview.reduce((sum, s) => sum + Number(s.operational_tasks || 0), 0);
  const deptDelTasks = deptOverview.reduce((sum, s) => sum + Number(s.delivery_tasks || 0), 0);
  const deptAvgScore = deptOverview.length ? Number((deptOverview.reduce((sum, s) => sum + Number(s.live_score || 0), 0) / deptOverview.length).toFixed(2)) : 0;
  const own = scoped.filter(row => row.assignment && same(row.assignment.assignee_id, session.id));
  const delegated = scoped.filter(row => row.assignment && !same(row.assignment.assignee_id, session.id));
  const unassigned = scoped.filter(row => !row.assignment);
  const needsReview = scoped.filter(row => row.source_changed || !row.assignee_eligible);
  const scopedKpis = data.kpis.filter(row => String(row.year) === year && (department === 'all' || same(row.department_id, department)));
  const confirmedCompletion = scopedKpis.length
    ? scopedKpis.reduce((total, kpi) => total + Number(kpi.personal_weight || 0) * Number(kpi.confirmed_progress || 0), 0)
    : scoped.reduce((total, row) => total + row.personal_weight * Number(row.assignment?.confirmed_progress || 0), 0);
  const work = (page === 'own' ? own : page === 'delegated' ? delegated : scoped).filter(row => [row.activity, row.activity_code, row.kpa_title, row.kpi_title].some(text => text.toLowerCase().includes(query.toLowerCase())));
  const deptStaff = (data.department_members?.length ? data.department_members : data.team).filter(member => department === 'all' || same(member.department_id, department));
  const managers = data.managers.filter(member => department === 'all' || same(member.department_id, department));
  const dept = id => data.departments.find(item => same(item.id, id));
  const personLabel = id => same(id, session.id) ? 'Me · own work' : [...data.managers, ...data.employees, ...data.team, ...(data.department_members || [])].find(person => same(person.id, id))?.name || 'Previous owner';
  const assignee = row => {
    if (!row.assignment) return 'Choose owner(s)';
    const ids = row.assignment.co_owner_ids?.length ? row.assignment.co_owner_ids : [row.assignment.assignee_id];
    if (ids.length === 1) return personLabel(ids[0]);
    return `${personLabel(ids[0])} + ${ids.length - 1} co-owner${ids.length - 1 === 1 ? '' : 's'}`;
  };
  const delegationOwners = delegation => {
    if (!delegation) return null;
    const ids = delegation.co_owner_ids?.length ? delegation.co_owner_ids : [delegation.assignee_id];
    return ids.map(id => same(id, session.id) ? session.name : personLabel(id)).join(', ');
  };
  const navigation = [
    ['overview', 'Overview', LayoutDashboard, ['overview'], 'Performance & priorities'],
    ['own', 'My work', UserCheck, ['own', 'extra'], 'Planned tasks & extra work'],
    ['team', 'Department work', Users, ['team', 'delegated'], 'All staff progress & tasks'],
  ];
  const currentSection = navigation.find(([, , , views]) => views.includes(page));
  const sectionTabs = ['breakdown', 'activities'].includes(page) ? [['breakdown', 'Plan structure', FolderTree, scopedKpis.length], ['activities', 'Assign work', ClipboardList, unassigned.length]] : ['delegated', 'team'].includes(page) && (delegated.length > 0 || page === 'delegated') ? [['team', 'Department progress', Users, deptStaff.length], ['delegated', 'Delegated work', Network, delegated.length]] : [];
  function assignKpi(row) { const kpi = data.kpis.find(item => same(item.plan_id, row.plan_id) && item.kpi_code === row.kpi_code); if (kpi) setModal({ kind: 'kpi', row: kpi }); }


  return <div className="app-shell planning-shell hof-shell">
    {mobile && <button className="nav-scrim" aria-label="Close navigation" onClick={() => setMobile(false)} />}
    <aside className={`sidebar ${mobile ? 'sidebar-open' : ''}`}>
      <RouteLink className="brand" href="/hof/overview" onNavigate={() => navigate('overview')}><Brand /></RouteLink>
      <div className="workspace-label"><span className="workspace-dot" /> PERFORMANCE WORKSPACE</div><WorkspaceSwitcher session={session} active="hof" /><div className="nav-caption">HEAD OF FUNCTION</div>
      <nav className="workspace-primary-nav" aria-label="HOF workspace">{navigation.map(([key, label, Icon, views, caption]) => <RouteLink href={workspacePath('hof', key)} aria-current={views.includes(page) ? 'page' : undefined} className={`nav-item ${views.includes(page) ? 'nav-active' : ''}`} key={key} onNavigate={() => navigate(key)}><Icon size={20} /><span>{label}<small>{caption}</small></span></RouteLink>)}</nav>
      <div className="workspace-nav-divider" /><div className="nav-caption">REVIEWS & PERFORMANCE</div><nav aria-label="Reviews and performance"><RouteLink className={`nav-item workspace-utility-link ${page === 'reviews' ? 'nav-active' : ''}`} aria-current={page === 'reviews' ? 'page' : undefined} href="/hof/reviews" onNavigate={() => navigate('reviews')}><CheckCircle2 size={18} /><span>Task reviews</span></RouteLink>{canFeature(session, 'documents') && <RouteLink className={`nav-item workspace-utility-link ${page === 'documents' ? 'nav-active' : ''}`} aria-current={page === 'documents' ? 'page' : undefined} href="/hof/documents" onNavigate={() => navigate('documents')}><FolderOpen size={18} /><span>Evaluation documents</span></RouteLink>}{canFeature(session, 'incidents') && <RouteLink className={`nav-item workspace-utility-link ${page === 'incidents' ? 'nav-active' : ''}`} aria-current={page === 'incidents' ? 'page' : undefined} href="/hof/incidents" onNavigate={() => navigate('incidents')}><AlertTriangle size={18} /><span>Service incidents</span></RouteLink>}{canFeature(session, 'monthly_kpi') && <RouteLink className={`nav-item workspace-utility-link ${page === 'results' ? 'nav-active' : ''}`} aria-current={page === 'results' ? 'page' : undefined} href="/hof/results" onNavigate={() => navigate('results')}><Target size={18} /><span>Monthly KPI Results</span></RouteLink>}{canFeature(session, 'tv_display') && <a className="nav-item workspace-utility-link" href="/display" target="_blank" rel="noopener noreferrer"><Monitor size={18} /><span>TV display</span><ArrowRight size={14} /></a>}</nav><div className="sidebar-bottom"><div className="sidebar-user"><ProfileAvatarButton session={session} onSession={onSession} small /><span><strong>{session.name}</strong><small>Head of function</small></span><button className="icon-button" aria-label="Sign out" onClick={logout}><LogOut size={17} /></button></div></div>
    </aside>
    <div className="workspace"><header className="topbar"><div className="breadcrumb"><button className="icon-button mobile-menu" aria-label="Open navigation" onClick={() => setMobile(true)}><Menu size={22} /></button><span>CPSTL</span><ChevronRight size={14} /><strong>{page === 'reviews' ? 'Task reviews' : page === 'documents' ? 'Evaluation documents' : page === 'incidents' ? 'Service incidents' : page === 'personal' ? 'My allocation' : page === 'results' ? 'Monthly KPI Results' : currentSection?.[1] || 'Head of function'}</strong></div><div className="topbar-right"><span className="planning-role"><UserCheck size={15} />Head of function</span><ProfileAvatarButton session={session} onSession={onSession} small /></div></header>
      <main>
        {page === 'documents' ? <Suspense fallback={viewFallback}><EvaluationDocumentsWorkspace session={session} embedded /></Suspense> : page === 'incidents' ? <Suspense fallback={viewFallback}><IncidentWorkspace session={session} embedded /></Suspense> : page === 'extra' ? <Suspense fallback={viewFallback}><ExtraWorkWorkspace title="My work" session={session} plannedHref="/hof/own" onPlanned={() => navigate('own')} onScorecard={canFeature(session, 'scorecard') ? () => setScorecard({ id: session.id, name: session.name }) : undefined} notificationTarget={notificationTarget} /></Suspense> : page === 'reviews' ? <Suspense fallback={viewFallback}><DeliveryWorkspace session={session} onSession={onSession} page="reviews" onPage={() => navigate('reviews')} embedded notificationTarget={notificationTarget} /></Suspense> : ['personal', 'results'].includes(page) ? <Suspense fallback={viewFallback}>{page === 'personal' ? <PersonalAllocationWorkspace session={session} embedded navigationGuard={allocationGuard} onBack={() => navigate('overview')} /> : <MonthlyKpiWorkspace session={session} embedded notificationTarget={notificationTarget} />}</Suspense> : <>
        {!['overview', 'own', 'team'].includes(page) && <div className="page-heading page-heading-compact hof-page-heading"><div><h1>{currentSection?.[1] || 'Head of function'}</h1></div><div className="heading-actions">{data.departments.length > 0 && <button type="button" className="btn btn-secondary" onClick={() => setDeptSummary(true)}><FileSpreadsheet size={16} />Dept summary &amp; freeze</button>}{canFeature(session, 'scorecard') && <button type="button" className="btn btn-secondary" onClick={() => setScorecard({ id: session.id, name: session.name })}><FileDown size={16} />Scorecard PDF</button>}</div></div>}
        {error && <div className="load-error"><ErrorBox error={error} /><button className="btn btn-secondary" onClick={refresh}>Retry</button></div>}
        {loading ? <div className="content-loading"><LoaderCircle className="spin" /><p>Loading your work and team…</p></div> : !error && <>
          {page !== 'team' && sectionTabs.length > 0 && <nav className="workspace-section-tabs" aria-label={['breakdown', 'activities'].includes(page) ? 'Plan and assignment views' : 'Team delivery views'}>{sectionTabs.map(([key, label, Icon, count]) => <RouteLink key={key} href={workspacePath('hof', key)} aria-current={page === key ? 'page' : undefined} className={page === key ? 'is-active' : ''} onNavigate={() => navigate(key)}><Icon size={17} /><span>{label}</span><small>{count}</small></RouteLink>)}</nav>}
          {['breakdown', 'activities', 'delegated'].includes(page) && <div className="hof-filters"><span><Building2 size={16} />Your scope</span><select aria-label="Performance year" value={year} onChange={e => setYear(e.target.value)}>{years.map(value => <option key={value}>{value}</option>)}</select>{data.departments.length > 1 ? <><select aria-label="Department scope" value={department} onChange={e => setDepartment(e.target.value)}><option value="all">All my departments</option>{data.departments.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select><small>{data.departments.length} departments led by you</small></> : <strong className="hof-single-department">{data.departments[0]?.name || (loading ? 'Loading department...' : 'No department assigned')}</strong>}</div>}
          {page === 'overview' && (
            <>
              <HofOverview
                session={session}
                departments={data.departments}
                department={department}
                onDepartmentChange={setDepartment}
                year={year}
                years={years}
                onYearChange={setYear}
                deptStaff={deptStaff}
                deptOverview={deptOverview}
                deptAvgScore={deptAvgScore}
                deptTotalTasks={deptTotalTasks}
                deptOpTasks={deptOpTasks}
                deptDelTasks={deptDelTasks}
                deptCompletedTasks={deptCompletedTasks}
                deptPendingReviews={deptPendingReviews}
                ownCount={own.length}
                canScorecard={canFeature(session, 'scorecard')}
                onNavigate={navigate}
                onOpenScorecard={setScorecard}
                onOpenSummary={() => setDeptSummary(true)}
                orgChart={<Suspense fallback={viewFallback}><OrganizationChart /></Suspense>}
                orgChartOpen={chartOpen}
                onToggleOrgChart={() => setChartOpen(prev => !prev)}
              />
              <YoyAnalyticsPanel year={year} departmentId={department} title="Year-over-Year Department Analytics" />
              {scoped.length > 0 && <WorkFocus items={scoped.filter(row => !row.assignment || row.source_changed || !row.assignee_eligible || Number(row.assignment.confirmed_progress) < 100).map(row => ({ id: `${row.plan_id}-${row.activity_code}`, title: row.activity, meta: `${row.kpa_title} → ${row.kpi_title}`, due: row.assignment?.due_date || row.due_date, status: !row.assignment ? 'Assign an owner' : row.source_changed || !row.assignee_eligible ? 'Review assignment' : `${Number(row.assignment.confirmed_progress)}% approved`, priority: !row.assignment || row.source_changed || !row.assignee_eligible ? 1 : undefined, onOpen: () => setModal({ kind: 'assign', row }) }))} subtitle="Ownership gaps, deadlines and assignments that need review" />}
            </>
          )}
          {needsReview.length > 0 && <div className="hof-review-note"><Target size={18} /><span><strong>{needsReview.length} assignment{needsReview.length === 1 ? '' : 's'} need review.</strong> A published activity or reporting relationship changed. Open its assignment to confirm an eligible owner.</span></div>}
          {!['overview', 'team', 'own'].includes(page) && scoped.length > 0 && <><Timeliness value={weightedTimeliness(scoped, row => row.personal_weight)} /><div className="form-note hof-confirmed"><CheckCircle2 size={20} /><span><strong>{Number(confirmedCompletion.toFixed(2))}% approved work completion</strong></span></div></>}
          {page === 'activities' && <section className="panel mixed-kpi-list"><div className="panel-heading"><div><h2>Assign a complete KPI (1 or multiple co-owners) <span className="count-label">{scopedKpis.length}</span></h2><p>Assign to one manager/employee, link individual team KPIs, or trace bottlenecks</p></div></div>{!scopedKpis.length ? <Empty icon={Target} title="No published KPIs in this scope" text="Choose a published performance year and department." /> : scopedKpis.map(kpi => <article className="mixed-kpi-card" key={`${kpi.plan_id}-${kpi.kpi_code}`}><div><small>KPI · {dept(kpi.department_id)?.name}{kpi.kpa_category ? ` · ${kpi.kpa_category}` : ''}</small><h3>{kpi.kpi_title}</h3><p>{kpi.activities.length} activities · {percent(kpi.personal_weight)} of HOF plan · {kpi.confirmed_progress}% approved completion{kpi.aligned_children_count > 0 ? ` · ${kpi.aligned_children_count} linked team KPI${kpi.aligned_children_count === 1 ? '' : 's'}` : ''}</p><p>{kpi.delegation ? `Responsible owner(s): ${delegationOwners(kpi.delegation)}` : 'No overall KPI owner assigned'}</p>{kpi.delegation && !kpi.valid && <Badge tone="draft">KPI assignment needs review</Badge>}</div><div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}><button type="button" className="btn btn-secondary btn-small" onClick={() => setAlignTarget({ planId: kpi.plan_id, kpiCode: kpi.kpi_code, title: kpi.kpi_title })}><Link2 size={14} />{kpi.aligned_children_count > 0 ? `Linked (${kpi.aligned_children_count})` : 'Link team KPIs'}</button><button type="button" className="btn btn-secondary btn-small" onClick={() => setTraceTarget({ planId: kpi.plan_id, kpiCode: kpi.kpi_code, title: kpi.kpi_title })}><GitBranch size={14} />Trace %</button><button className="btn btn-primary" onClick={() => assignKpi(kpi)}><UserCheck size={15} />{kpi.delegation ? 'Edit KPI owner(s)' : 'Assign KPI'}</button></div></article>)}</section>}
          {page === 'overview' ? null : page === 'breakdown' ? <PlanBreakdown key={`${year}-${department}`} activities={scoped} departmentOf={dept} assigneeOf={assignee} onAssign={row => setModal({ kind: 'assign', row })} onAssignKpi={assignKpi} onAssignKpa={row => setModal({ kind: 'kpa', row })} onAssignScorecard={row => setModal({ kind: 'scorecard', row })} onLinkKpi={kpi => setAlignTarget({ planId: kpi.plan_id, kpiCode: kpi.kpi_code, title: kpi.kpi_title })} onTraceKpi={kpi => setTraceTarget({ planId: kpi.plan_id, kpiCode: kpi.kpi_code, title: kpi.kpi_title })} /> : page === 'team' ? <>
            <section className="hof-ov-hero" aria-label="Department work overview" style={{ marginBottom: 18 }}>
              <div className="hof-ov-hero-left">
                <div className="hof-ov-eyebrow-row">
                  <span className="bento-hero-eyebrow"><span className="bento-hero-dot" />CPSTL · Department Work &amp; Progress</span>
                  <span className="hof-ov-dept-pill">
                    <Building2 size={12} />
                    {data.departments.length === 1 ? data.departments[0].name : department === 'all' ? `All ${data.departments.length} departments` : dept(department)?.name || 'Department'}
                  </span>
                  <span className="hof-ov-dept-pill">{deptOverview.length} active · {deptStaff.length} staff</span>
                </div>
                <h1>Department work</h1>
                <p className="hof-ov-hero-sub">Inspect every staff member’s KPAs and tasks, approve pending submissions, adjust marks, or export individual scorecards.</p>
                <div className="hof-ov-controls">
                  {data.departments.length > 1 && (
                    <select className="hof-ov-scope-select" aria-label="Department scope" value={department} onChange={e => setDepartment(e.target.value)}>
                      <option value="all">All my departments ({data.departments.length})</option>
                      {data.departments.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                    </select>
                  )}
                  {sectionTabs.length > 1 && sectionTabs.map(([key, label, , count]) => (
                    <RouteLink key={key} href={workspacePath('hof', key)} className={`hof-ov-btn ${page === key ? 'is-primary' : ''}`} style={{ textDecoration: 'none' }} onNavigate={() => navigate(key)}>
                      {label} ({count})
                    </RouteLink>
                  ))}
                  {data.departments.length > 0 && (
                    <button type="button" className="hof-ov-btn" onClick={() => setDeptSummary(true)}>
                      <FileSpreadsheet size={14} /> Dept summary &amp; freeze
                    </button>
                  )}
                  {canFeature(session, 'scorecard') && (
                    <button type="button" className="hof-ov-btn" onClick={() => setScorecard({ id: session.id, name: session.name })}>
                      <FileDown size={14} /> Scorecard PDF
                    </button>
                  )}
                </div>
              </div>
              <div className="hof-ov-strip">
                <div className="hof-ov-strip-tile">
                  <div className="hof-ov-strip-head"><span>Active plans</span><Users size={14} /></div>
                  <div className="hof-ov-strip-val"><strong>{deptOverview.length}</strong><small>of {deptStaff.length} staff</small></div>
                </div>
                <div className="hof-ov-strip-tile">
                  <div className="hof-ov-strip-head"><span>Department avg</span><Target size={14} /></div>
                  <div className="hof-ov-strip-val"><strong>{deptOverview.length ? `${Number(deptAvgScore).toFixed(2)}%` : '—'}</strong><small>{year} scope</small></div>
                </div>
                <div className="hof-ov-strip-tile">
                  <div className="hof-ov-strip-head"><span>Tracked tasks</span><ClipboardList size={14} /></div>
                  <div className="hof-ov-strip-val"><strong>{deptTotalTasks}</strong><small>{deptOpTasks} ops · {deptDelTasks} del.</small></div>
                </div>
                <div className="hof-ov-strip-tile">
                  <div className="hof-ov-strip-head"><span>Completed / Pending</span><CheckCircle2 size={14} /></div>
                  <div className="hof-ov-strip-val"><strong>{deptCompletedTasks}</strong><small>{deptPendingReviews > 0 ? `${deptPendingReviews} awaiting review` : 'at 100% marks'}</small></div>
                </div>
              </div>
            </section>
            <Suspense fallback={viewFallback}><DeliveryWorkspace session={session} onSession={onSession} page="team" onPage={() => navigate('team')} embedded hideHeader departmentFilter={department} initialOwner={focusPerson} notificationTarget={notificationTarget} /></Suspense>
            {managers.length > 0 && delegated.length > 0 && <section className="panel hof-team-panel"><div className="panel-heading"><div><h2>Manager delivery <span className="count-label">{managers.length}</span></h2><p>Assigned activity weight belongs to the selected year’s personal plan</p></div></div><div className="table-scroll"><table><thead><tr><th>Manager / department</th><th>Activities assigned</th><th>Share of personal plan</th><th>Approved completion</th><th /></tr></thead><tbody>{managers.map(manager => { const rows = delegated.filter(row => (same(row.assignment.assignee_id, manager.id) || (row.assignment.co_owner_ids || []).some(id => same(id, manager.id))) && same(row.department_id, manager.department_id)); const weight = rows.reduce((sum, row) => sum + row.personal_weight, 0); const progress = weight ? rows.reduce((sum, row) => sum + row.personal_weight * Number(row.assignment.confirmed_progress || 0), 0) / weight : null; return <tr key={`${manager.id}-${manager.department_id}`}><td><div className="person-name"><Avatar name={manager.name} src={manager.avatar_url} /><span><strong>{manager.name}</strong><small>{dept(manager.department_id)?.name}</small></span></div></td><td>{rows.length}</td><td>{percent(weight)}</td><td>{progress === null ? 'No assigned work' : `${Number(progress.toFixed(2))}% approved`}</td><td>{canFeature(session, 'scorecard') && <button type="button" className="text-button" onClick={() => setScorecard({ id: manager.id, name: manager.name })}><FileDown size={14} />Scorecard PDF</button>}</td></tr>; })}</tbody></table></div></section>}
            <details className="reporting-details" style={{ marginTop: 18 }}>
              <summary><Users size={18} /><span><strong>All department staff directory ({deptStaff.length} people)</strong><small>View everyone in your department including staff without published {year} plans yet</small></span><ChevronRight size={18} /></summary>
              <section className="panel hof-team-panel" style={{ marginTop: 10 }}>{!deptStaff.length ? <Empty icon={Users} title="No department members found" text="Active department members appear here." /> : <div className="hof-team-grid">{deptStaff.map(member => <article key={`${member.id}-${member.department_id}`}><Avatar name={member.name} src={member.avatar_url} /><div><strong>{member.name}</strong><small>{member.employee_number} · {member.designation}</small><span>{dept(member.department_id)?.name}</span></div><Badge>{member.responsibility === 'manager' ? 'Manager' : member.responsibility === 'hof' ? 'HOF' : 'Employee'}</Badge>{canFeature(session, 'scorecard') && <button type="button" className="text-button" onClick={() => setScorecard({ id: member.id, name: member.name })}><FileDown size={14} />PDF</button>}</article>)}</div>}</section>
            </details>
          </> : page === 'own' ? <Suspense fallback={viewFallback}><DeliveryWorkspace session={session} onSession={onSession} page="tasks" onPage={next => navigate(next === 'extra' ? 'extra' : 'own')} embedded hideHeader showWorkHero extraHref="/hof/extra" onExtra={() => navigate('extra')} onOpenSummary={data.departments.length > 0 ? () => setDeptSummary(true) : undefined} notificationTarget={notificationTarget} /></Suspense> : page === 'delegated' ? <DelegatedWork rows={delegated} people={[...data.team, ...(data.department_members || []), ...data.managers, ...data.employees]} departmentOf={dept} query={query} onQuery={setQuery} onAssign={row => setModal({ kind: 'assign', row })} /> : <section className="panel hof-activity-panel"><div className="panel-heading"><div><h2>Published activities <span className="count-label">{work.length}</span></h2><p>KPA → KPI → activity, with its agreed contribution to your personal plan</p></div></div><div className="hof-search"><Search size={16} /><input aria-label="Search activities" placeholder="Search activities, KPAs or KPIs…" value={query} onChange={e => setQuery(e.target.value)} /></div>
            {!work.length ? <Empty icon={ClipboardList} title={!scoped.length ? 'No published activities in this scope' : page === 'own' ? 'Your own work will appear here' : page === 'delegated' ? 'No work delegated yet' : 'No matching activities'} text={!scoped.length ? 'Your Plan Editor must publish a plan with activities for the selected year and departments.' : 'Use Assign work to choose an owner for a published activity.'} action={scoped.length > 0 && page !== 'activities' ? <button className="btn btn-primary" onClick={() => navigate('activities')}>Assign work <ArrowRight size={16} /></button> : null} /> : <div className="hof-activities">{work.map(row => <article className="hof-activity" key={`${row.plan_id}-${row.activity_code}`}>
              <div className="hof-activity-main"><div className="hof-activity-meta"><span>{dept(row.department_id)?.code}</span><small>{row.plan_code} · {row.activity_code}</small><Badge tone={row.source_changed || !row.assignee_eligible ? 'draft' : row.assignment ? 'neutral' : 'draft'}>{labelFor(row)}</Badge>{row.execution_mode === 'operational' && <Badge tone="mint">Operational / SLA{row.sla_hours ? ` · ${row.sla_hours}h` : ''}</Badge>}</div><h3>{row.activity}</h3><p className="hof-breadcrumb">{row.kpa_title}<ChevronRight size={12} />{row.kpi_title}</p><div className="hof-activity-facts"><span><Target size={13} /><strong>{percent(row.personal_weight)}</strong> of personal plan</span><span>{percent(row.activity_weight)} within KPI</span><span>Target: {row.target_value}{row.target_unit === 'percent' ? '%' : ` ${row.target_unit}`}</span></div>{(row.source_document || row.notes || row.assignment?.instructions || row.assignment?.progress_note) && <InfoDetails title="Notes & instructions">{row.source_document && <p className="hof-activity-note" style={{ whiteSpace: 'pre-line' }}><strong>Source document for evaluation:</strong>{'\n'}{row.source_document}</p>}{row.notes && <p className="hof-activity-note">{row.notes}</p>}{row.assignment?.instructions && <p className="hof-activity-note"><strong>Instructions:</strong> {row.assignment.instructions}</p>}{row.assignment?.progress_note && <p className="hof-activity-note"><strong>Latest update:</strong> {row.assignment.progress_note}</p>}</InfoDetails>}</div>
              <div className="hof-activity-side"><strong>{assignee(row)}</strong><small>{row.assignment ? (row.assignment.due_date ? `Due ${row.assignment.due_date}` : 'No assignment deadline') : row.due_date ? `Plan due ${row.due_date}` : 'No plan deadline'}</small>{row.assignment && <div className="hof-progress"><Timeliness value={row.timeliness} compact /><span>Reported <strong>{Number(row.assignment.reported_progress)}%</strong></span><div className="hof-progress-track"><span style={{ width: `${Number(row.assignment.reported_progress)}%` }} /></div><small>{Number(row.assignment.confirmed_progress) > 0 ? `${Number(row.assignment.confirmed_progress)}% approved · outcome score separate` : "Unverified · not a KPI score"}</small></div>}<div className="hof-activity-buttons">{row.assignment && <button type="button" className="btn btn-secondary btn-small" onClick={() => setSourceDocsTarget({ workAssignmentId: row.assignment.id, activityTitle: row.activity })}><FolderOpen size={13} />Source docs</button>}{row.assignment?.own_review_configured && same(row.assignment.assignee_id, session.id) && <RouteLink className="btn btn-primary btn-small" href="/delivery/tasks">Open work &amp; confirm completion</RouteLink>}<button className={`btn ${row.assignment ? 'btn-secondary' : 'btn-primary'} btn-small`} onClick={() => setModal({ kind: 'assign', row })}><Pencil size={13} />{row.assignment ? 'Edit assignment' : 'Assign activity'}</button>{row.assignment && same(row.assignment.assignee_id, session.id) && !row.source_changed && !row.assignment.own_review_configured && <button className="btn btn-secondary btn-small" onClick={() => setModal({ kind: 'progress', row })}>Update progress</button>}</div></div>
            </article>)}</div>}</section>}
          {data.retired_assignments.length > 0 && <details className="hof-retired"><summary>{data.retired_assignments.length} previous assignment{data.retired_assignments.length === 1 ? '' : 's'} outside the current published scope</summary><p>These records are retained for history and excluded from the active work totals.</p>{data.retired_assignments.map(row => <span key={row.id}>{row.activity_code}</span>)}</details>}
          {!['overview', 'team', 'own'].includes(page) && <InfoDetails title="About completion"><div className="form-note hof-progress-note"><Target size={18} /><span><strong>Independent KPI scoring.</strong> Each person’s score is calculated from their own published plan and approved work. Supervisors review submissions, give marks, or deduct marks directly.</span></div></InfoDetails>}
        </>}
        </>}
        <footer className="workspace-footer"><span><span className="footer-dot" />CPSTL Performance Management</span><span>Ceylon Petroleum Storage Terminals Limited</span></footer>
      </main>
    </div>
    {modal && <Modal title={modal.kind === 'scorecard' ? `Assign Balanced Scorecard · ${modal.row.category}` : modal.kind === 'kpa' ? 'Assign a complete KPA' : modal.kind === 'kpi' ? 'Assign a complete KPI' : modal.kind === 'assign' ? 'Assign / share a published activity' : 'Update my reported progress'} subtitle={modal.row.activity || modal.row.kpa_title || modal.row.category} onClose={() => setModal(null)}>{['assign', 'kpi', 'kpa', 'scorecard'].includes(modal.kind) ? <MixedAssignmentForm kind={modal.kind === 'assign' ? 'activity' : modal.kind} row={modal.row} managers={data.managers} employees={data.employees} session={session} onClose={() => setModal(null)} onSaved={saved} /> : <ProgressForm row={modal.row} onClose={() => setModal(null)} onSaved={saved} />}</Modal>}
    {scorecard && <Suspense fallback={null}><ScorecardModal ownerId={Number(scorecard.id)} ownerName={scorecard.name} initialYear={year} onClose={() => setScorecard(null)} /></Suspense>}
    {deptSummary && data.departments.length > 0 && <Suspense fallback={null}><DepartmentSummaryModal departments={data.departments} initialDepartmentId={department === 'all' ? data.departments[0].id : department} initialYear={year || new Date().getFullYear()} onClose={() => setDeptSummary(false)} /></Suspense>}
    {sourceDocsTarget && <Suspense fallback={null}><SourceDocumentUploadModal workAssignmentId={sourceDocsTarget.workAssignmentId} activityTitle={sourceDocsTarget.activityTitle} onClose={() => setSourceDocsTarget(null)} onUploaded={msg => setToast(msg || 'Source documents updated.')} /></Suspense>}
    {alignTarget && <Suspense fallback={null}><KpiAlignmentModal planId={alignTarget.planId} kpiCode={alignTarget.kpiCode} title={alignTarget.title} onClose={() => setAlignTarget(null)} onSaved={async msg => { setAlignTarget(null); await refresh(); setToast(msg); }} /></Suspense>}
    {traceTarget && <Suspense fallback={null}><KpiTraceModal planId={traceTarget.planId} kpiCode={traceTarget.kpiCode} title={traceTarget.title} onClose={() => setTraceTarget(null)} onScorecard={canFeature(session, 'scorecard') ? member => setScorecard(member) : undefined} /></Suspense>}
    {toast && <div className="toast" role="status"><CheckCircle2 size={18} /><span>{toast}</span><button className="icon-button" aria-label="Dismiss notification" onClick={() => setToast('')}><X size={15} /></button></div>}
  </div>;
}

function ProgressForm({ row, onClose, onSaved }) {
  const [progress, setProgress] = useState(row.assignment.reported_progress), [note, setNote] = useState('');
  const [error, setError] = useState(null), [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault(); setBusy(true); setError(null);
    try { await request(`/hof/assignments/${row.assignment.id}/progress`, { method: 'PUT', body: { version: Number(row.assignment.version), reported_progress: Number(progress), progress_note: note } }); await onSaved('Reported progress saved. It remains unverified.'); }
    catch (err) { setError(err); }
    finally { setBusy(false); }
  }
  return <form onSubmit={submit}><div className="modal-body"><ErrorBox error={error} /><Field label="Reported progress (%)" required><input type="number" min="0" max="100" step="0.01" value={progress} onChange={e => setProgress(e.target.value)} required /></Field><Field label="Progress update" required><textarea rows={4} required maxLength={1000} value={note} onChange={e => setNote(e.target.value)} placeholder="Describe what you have done and what remains" /></Field><div className="form-note"><Target size={18} /><span>Even 100% reported progress is unverified. It does not confirm completion or increase an approved KPI score.</span></div></div><div className="modal-footer"><button className="btn btn-secondary" type="button" disabled={busy} onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy}>{busy ? <LoaderCircle className="spin" size={16} /> : <CheckCircle2 size={16} />}Save reported progress</button></div></form>;
}




