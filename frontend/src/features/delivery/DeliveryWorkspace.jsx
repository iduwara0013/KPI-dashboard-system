import Timeliness from '../../components/Timeliness.jsx';
import { same, statuses, editable } from './deliveryFormat.js';
import AssignedActivities from './AssignedActivities.jsx';
import TeamWork from './TeamWork.jsx';
import GroupedTaskList from './GroupedTaskList.jsx';
import KpiResponsibilities from './KpiResponsibilities.jsx';
import KpiHandoffForm from './KpiHandoffForm.jsx';
import ActivityAssignmentForm from './ActivityAssignmentForm.jsx';
import BreakdownForm from './BreakdownForm.jsx';
import TaskAction from './TaskAction.jsx';
import SubmissionHistory from './SubmissionHistory.jsx';
import PersonalPlanWork from './PersonalPlanWork.jsx';
import './personal-plan-work.css';
import OwnedPlanKpisPanel from '../alignment/OwnedPlanKpisPanel.jsx';
import DashboardCharts from '../../components/DashboardCharts.jsx';
import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, ArrowRight, BarChart3, Building2, CalendarDays, CheckCircle2, ChevronRight, ClipboardList, Clock3, FileCheck2, FileDown, FolderOpen, FolderTree, LayoutDashboard, LoaderCircle, LogOut, Menu, MinusCircle, Monitor, Network, RefreshCw, Search, Send, SlidersHorizontal, Target, UserCheck, Users, X } from 'lucide-react';
import { request } from '../../services/api.js';
import { ProfileAvatarButton } from '../../components/ProfilePhotoControl.jsx';
import WorkspaceSwitcher, { canFeature, isHybridPlanDelivery } from '../../components/WorkspaceSwitcher.jsx';
import { InfoDetails, Avatar, Brand, Empty, ErrorBox, Field, Modal, RouteLink } from '../../components/ui.jsx';
import '../planning/planning.css';
import './delivery.css';
import './extra-work.css';
import { defaultDeliveryPage, workspacePath } from '../../app/workspaceRoutes.js';
import '../allocations/allocations.css';
import WorkFocus from '../../components/WorkFocus.jsx';

const ExtraWorkWorkspace = lazy(() => import('./ExtraWorkWorkspace.jsx'));
const OrganizationChart = lazy(() => import('../organization/OrganizationChart.jsx'));
const PersonalAllocationWorkspace = lazy(() => import('../allocations/PersonalAllocationWorkspace.jsx'));
const MonthlyKpiWorkspace = lazy(() => import('../kpi/MonthlyKpiWorkspace.jsx'));
const ScorecardModal = lazy(() => import('../scorecard/ScorecardModal.jsx'));
const IncidentWorkspace = lazy(() => import('../incidents/IncidentWorkspace.jsx'));
const EvaluationDocumentsWorkspace = lazy(() => import('../documents/EvaluationDocumentsWorkspace.jsx'));
const SourceDocumentUploadModal = lazy(() => import('../documents/SourceDocumentUploadModal.jsx'));
const KpiTraceModal = lazy(() => import('../alignment/KpiTraceModal.jsx'));

const empty = { managed: [], tasks: [], reviews: [], supervised_tasks: [], supervised_scores: {}, people: [], employees: [], departments: [], submissions: [], roles: [], delegated_kpis: [], planned_work: [], plan_reviewers: [], owned_plan_kpis: [] };
const viewFallback = <div className="content-loading"><LoaderCircle className="spin" /><p>Loading view…</p></div>;


export default function DeliveryWorkspace({ session, onSession, page, onPage, onHof, onNavigatePath, notificationTarget, embedded = false, hideHeader = false, showWorkHero = false, extraHref = '/delivery/extra', onExtra, onOpenSummary, departmentFilter = 'all', initialOwner = 'all' }) {
  const allocationGuard = useRef(null);
  const hybrid = isHybridPlanDelivery(session);
  const [data, setData] = useState(empty), [loading, setLoading] = useState(true), [error, setError] = useState(null);
  const [mobile, setMobile] = useState(false), [year, setYear] = useState('all'), [query, setQuery] = useState(''), [status, setStatus] = useState('all');
  const [modal, setModal] = useState(null), [toast, setToast] = useState(''), [scorecard, setScorecard] = useState(null), [sourceDocsTarget, setSourceDocsTarget] = useState(null);
  const [traceTarget, setTraceTarget] = useState(null);
  const [chartOpen, setChartOpen] = useState(false), [focusTeamOwner, setFocusTeamOwner] = useState(initialOwner ? String(initialOwner) : 'all');
  async function refresh() {
    try { const result = await request('/delivery/workspace'); setData(result); setError(null); return result; }
    catch (err) { setError(err); if (err.status === 401) onSession(null); }
    finally { setLoading(false); }
  }
  useEffect(() => { refresh(); }, []);
  useEffect(() => {
    if (!notificationTarget || notificationTarget.workspace !== 'delivery') return;
    setQuery(notificationTarget.task_id || notificationTarget.assignment_id || notificationTarget.delegation_id || notificationTarget.handoff_id ? '' : notificationTarget.search || ''); setYear('all'); setStatus('all'); setModal(null); setMobile(false);
    let active = true;
    refresh().then(result => {
      if (!active || !result) return;
      if (notificationTarget.task_id) {
        const task = [...result.reviews, ...result.tasks, ...(result.supervised_tasks || [])].find(row => same(row.id, notificationTarget.task_id));
        const receivedActivity = result.managed.find(row => row.task_branch && same(row.id, notificationTarget.task_id));
        if (!task && receivedActivity) { onPage('activities'); setModal({ kind: 'breakdown', parent: receivedActivity }); return; }
        if (!task) { setToast('This work has changed or is no longer available in your current scope.'); return; }
        const latest = result.submissions.filter(row => same(row.task_id, task.id))[0];
        const pending = notificationTarget.page === 'reviews' && task.status === 'submitted' && latest?.decision === 'pending' && (!notificationTarget.submission_id || same(latest.id, notificationTarget.submission_id));
        setModal({ kind: pending ? 'review' : 'history', task });
      } else if (notificationTarget.assignment_id) {
        const parent = result.managed.find(row => same(row.id, notificationTarget.assignment_id));
        if (parent) setModal({ kind: 'breakdown', parent });
        else setToast('This assignment is no longer available in your current scope.');
      } else if (notificationTarget.delegation_id || notificationTarget.handoff_id) {
        const kpi = result.delegated_kpis.find(row => notificationTarget.handoff_id ? row.handoff_kind === 'handoff' && same(row.source_id, notificationTarget.handoff_id) : row.handoff_kind !== 'handoff' && same(row.delegation.id, notificationTarget.delegation_id));
        if (kpi) setQuery(kpi.kpi_title);
        else setToast('This KPI is no longer available in your current scope.');
      }
    });
    return () => { active = false; };
  }, [notificationTarget]);
  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(''), 5000); return () => clearTimeout(timer); }, [toast]);
  async function saved(message) { await refresh(); setModal(null); setToast(message); }
  async function logout() { try { await request('/logout', { method: 'POST' }); onSession(null); } catch (err) { setError(err); } }
  function navigate(key, ownerId = 'all') { const go = () => { setFocusTeamOwner(ownerId ? String(ownerId) : 'all'); onPage(key); setQuery(''); setStatus('all'); setMobile(false); }; if (allocationGuard.current) allocationGuard.current(go); else go(); }
  function goPath(path) { const go = () => { setMobile(false); if (onNavigatePath) onNavigatePath(path); else window.location.assign(path); }; if (allocationGuard.current) allocationGuard.current(go); else go(); }
  const manager = data.managed.length > 0 || data.employees.length > 0 || data.roles.includes('manager') || session.workspaces?.includes('manager');
  const person = id => same(id, session.id) ? `${session.name} · me` : data.people.find(user => same(user.id, id))?.name || data.employees.find(user => same(user.id, id))?.name || 'Team member';
  const department = id => data.departments.find(item => same(item.id, id))?.name || 'Department';
  const match = row => (year === 'all' || String((row.parent || row).year) === year) && [row.title, row.activity, row.kpi_title, row.kpa_title, row.parent?.activity, row.parent?.kpa_title, row.parent?.kpi_title, person(row.assignee_id)].some(value => String(value || '').toLowerCase().includes(query.trim().toLowerCase()));
  const activities = data.managed.filter(match);
  const delegatedActivities = activities.filter(row => !same(row.owner_id, session.id));
  const delegatedKpis = data.delegated_kpis.filter(match);
  const tasks = data.tasks.filter(task => match(task) && (status === 'all' || task.status === status));
  const reviews = data.reviews.filter(match);
  const supervisedTasks = data.supervised_tasks || [];
  const teamTaskMap = new Map();
  for (const parent of data.managed) {
    for (const task of parent.tasks) teamTaskMap.set(String(task.id), { ...task, parent });
  }
  for (const task of supervisedTasks) teamTaskMap.set(String(task.id), task);
  const allTeamTasks = [...teamTaskMap.values()].filter(task => departmentFilter === 'all' || same(task.parent?.department_id, departmentFilter));
  const teamTasks = allTeamTasks.filter(match);
  const years = [...new Set([...data.managed.map(row => row.year), ...data.delegated_kpis.map(row => row.year), ...data.tasks.map(row => row.parent.year), ...data.reviews.map(row => row.parent.year), ...supervisedTasks.map(row => row.parent?.year), ...(data.planned_work || []).map(row => row.year), ...(data.owned_plan_kpis || []).map(row => row.year)].filter(Boolean))].sort((a, b) => b - a);
  const ownedPlanKpis = (data.owned_plan_kpis || []).filter(match);
  const workPages = ['tasks', 'activities', 'kpis'];
  const teamPages = ['reviews', 'team'];
  const showTeam = manager || onHof || data.reviews.length > 0 || supervisedTasks.length > 0 || teamPages.includes(page);
  const navigation = [
    ['overview', 'Overview', LayoutDashboard, ['overview']],
    ['tasks', 'My work', ClipboardList, [...workPages, 'extra']],
    ...(showTeam ? [['reviews', 'Team & reviews', Users, teamPages]] : []),
  ];
  const workTabs = [
    ['tasks', 'My tasks', UserCheck, tasks.length],
    ...(delegatedActivities.length > 0 || page === 'activities' ? [['activities', 'Assigned activities', ClipboardList, delegatedActivities.length]] : []),
    ...(delegatedKpis.length > 0 || page === 'kpis' ? [['kpis', 'Linked KPAs', Target, delegatedKpis.length]] : []),
  ];
  const teamTabs = [['reviews', 'Needs my review', CheckCircle2, reviews.length], ...(manager || supervisedTasks.length > 0 || page === 'team' ? [['team', 'Team progress', Users, teamTasks.length]] : [])];
  const sectionTabs = workPages.includes(page) ? (workTabs.length > 1 ? workTabs : []) : teamPages.includes(page) ? teamTabs : [];
  const personalYear = year === 'all' ? (years.includes(new Date().getFullYear()) ? new Date().getFullYear() : years[0]) : Number(year);
  const personalScore = data.personal_scores?.[personalYear];
  const myOpCount = tasks.filter(t => t.parent?.execution_mode === 'operational').length;
  const myDelCount = tasks.length - myOpCount;
  const teamSummary = (() => {
    const byId = new Map();
    const allPeople = [...data.people, ...data.employees];
    for (const task of teamTasks) {
      const id = String(task.assignee_id);
      if (!byId.has(id)) {
        const rec = allPeople.find(u => same(u.id, id));
        const liveRaw = data.supervised_scores?.[id];
        byId.set(id, {
          id,
          name: rec?.name || person(id),
          employee_number: rec?.employee_number || '',
          designation: rec?.designation || '',
          total: 0,
          operational: 0,
          delivery: 0,
          completed: 0,
          pending: 0,
          reportedSum: 0,
          liveScore: liveRaw !== undefined && liveRaw !== null ? Number(liveRaw) : null,
        });
      }
      const bucket = byId.get(id);
      bucket.total += 1;
      if (task.parent?.execution_mode === 'operational') bucket.operational += 1;
      else bucket.delivery += 1;
      if (Number(task.confirmed_progress || 0) >= 100) bucket.completed += 1;
      if (task.status === 'submitted') bucket.pending += 1;
      bucket.reportedSum += Number(task.reported_progress || 0);
    }
    return [...byId.values()].map(b => ({
      ...b,
      avgReported: b.total ? Number((b.reportedSum / b.total).toFixed(2)) : 0,
      liveScore: b.liveScore !== null ? Number(b.liveScore.toFixed(2)) : (b.total ? Number(((b.completed / b.total) * 100).toFixed(2)) : 0),
    })).sort((a, b) => (b.liveScore - a.liveScore) || a.name.localeCompare(b.name));
  })();
  const teamOpCount = teamSummary.reduce((sum, s) => sum + s.operational, 0);
  const teamDelCount = teamSummary.reduce((sum, s) => sum + s.delivery, 0);
  const teamPendingCount = teamSummary.reduce((sum, s) => sum + s.pending, 0);
  const teamCompletedCount = teamSummary.reduce((sum, s) => sum + s.completed, 0);
  const teamAvgScore = teamSummary.length ? Number((teamSummary.reduce((sum, s) => sum + s.liveScore, 0) / teamSummary.length).toFixed(2)) : 0;
  const effectiveTeamOwner = embedded ? (initialOwner ? String(initialOwner) : 'all') : focusTeamOwner;
  const heading = embedded && page === 'reviews' ? 'Task reviews' : page === 'overview' ? 'Overview' : [...workPages, 'extra'].includes(page) ? 'My work' : 'Team & reviews';
  const submissionsFor = task => data.submissions.filter(row => same(row.task_id, task.id));
  const focusItems = [...reviews.map(task => ({ id: `review-${task.id}`, title: task.title, meta: `Review requested · ${person(task.assignee_id)} · ${task.parent.activity}`, due: task.due_date || task.parent.due_date, status: 'Awaiting your review', priority: 1, onOpen: () => setModal({ kind: 'review', task }) })), ...tasks.filter(task => editable(task)).map(task => ({ id: `task-${task.id}`, title: task.title, meta: `${department(task.parent.department_id)} · ${task.self_confirm ? 'HOF confirmation' : `Reviewer: ${person(task.reviewer_id)}`}`, due: task.due_date || task.parent.due_date, status: task.status === 'needs_changes' ? 'Changes requested' : `${Number(task.reported_progress)}% reported`, priority: task.status === 'needs_changes' ? 0 : undefined, onOpen: () => setModal({ kind: task.status === 'needs_changes' ? 'history' : 'progress', task }) }))];


  const Content = embedded ? 'section' : 'main';
  return <div className={embedded ? 'delivery-embedded delivery-shell' : 'app-shell planning-shell delivery-shell'}>
    {!embedded && mobile && <button className="nav-scrim" aria-label="Close navigation" onClick={() => setMobile(false)} />}
    {!embedded && <>
    <aside className={`sidebar ${mobile ? 'sidebar-open' : ''}`}>
      <RouteLink className="brand" href={hybrid ? '/planning/overview' : workspacePath('delivery', defaultDeliveryPage(session))} onNavigate={() => hybrid ? goPath('/planning/overview') : navigate(defaultDeliveryPage(session))}><Brand /></RouteLink>
      <div className="workspace-label"><span className="workspace-dot" /> {hybrid ? 'PERFORMANCE WORKSPACE' : 'DELIVERY WORKSPACE'}</div>
      <WorkspaceSwitcher session={session} active="delivery" />
      {hybrid ? (
        <>
          <div className="nav-caption">PLAN EDITOR</div>
          <nav className="workspace-primary-nav" aria-label="Performance planning">
            <RouteLink href="/planning/overview" className="nav-item" onNavigate={() => goPath('/planning/overview')}>
              <LayoutDashboard size={20} /><span>Overview<small>Planning health &amp; priorities</small></span>
            </RouteLink>
            <RouteLink href="/planning/plans" className="nav-item" onNavigate={() => goPath('/planning/plans')}>
              <FolderTree size={20} /><span>Plans &amp; history<small>Plans, revisions &amp; publication</small></span>
            </RouteLink>
          </nav>
          <div className="workspace-nav-divider" />
          <div className="nav-caption">MY WORK</div>
          <nav className="workspace-primary-nav" aria-label="My employee work">
            <RouteLink href={workspacePath('delivery', 'overview')} aria-current={page === 'overview' ? 'page' : undefined} className={`nav-item ${page === 'overview' ? 'nav-active' : ''}`} onNavigate={() => navigate('overview')}>
              <LayoutDashboard size={20} /><span>My overview<small>Progress &amp; priorities</small></span>
            </RouteLink>
            <RouteLink href={workspacePath('delivery', 'tasks')} aria-current={workPages.includes(page) || page === 'extra' ? 'page' : undefined} className={`nav-item ${workPages.includes(page) || page === 'extra' ? 'nav-active' : ''}`} onNavigate={() => navigate('tasks')}>
              <ClipboardList size={20} /><span>My work<small>Planned tasks &amp; extra work</small></span>
            </RouteLink>
            {showTeam && (
              <RouteLink href={workspacePath('delivery', 'reviews')} aria-current={teamPages.includes(page) ? 'page' : undefined} className={`nav-item ${teamPages.includes(page) ? 'nav-active' : ''}`} onNavigate={() => navigate('reviews')}>
                <Users size={20} /><span>Team &amp; reviews<small>Approvals &amp; team progress</small></span>
                {data.reviews.length > 0 && <span className="nav-count">{data.reviews.length}</span>}
              </RouteLink>
            )}
          </nav>
          <div className="workspace-nav-divider" />
          <div className="nav-caption">MEASUREMENT &amp; REPORTS</div>
          <nav aria-label="Performance and reports">
            {canFeature(session, 'monthly_kpi') && <RouteLink className={`nav-item workspace-utility-link ${page === 'results' ? 'nav-active' : ''}`} aria-current={page === 'results' ? 'page' : undefined} href="/delivery/results" onNavigate={() => navigate('results')}><BarChart3 size={18} /><span>Monthly KPI Results</span></RouteLink>}
            {canFeature(session, 'documents') && <RouteLink className={`nav-item workspace-utility-link ${page === 'documents' ? 'nav-active' : ''}`} aria-current={page === 'documents' ? 'page' : undefined} href={workspacePath('delivery', 'documents')} onNavigate={() => navigate('documents')}><FolderOpen size={18} /><span>Evaluation documents</span></RouteLink>}
            {canFeature(session, 'incidents') && <RouteLink className={`nav-item workspace-utility-link ${page === 'incidents' ? 'nav-active' : ''}`} aria-current={page === 'incidents' ? 'page' : undefined} href={workspacePath('delivery', 'incidents')} onNavigate={() => navigate('incidents')}><AlertTriangle size={18} /><span>Service incidents</span></RouteLink>}
            {canFeature(session, 'tv_display', session.workspaces?.some(role => ['hof', 'manager'].includes(role))) && <a className="nav-item workspace-utility-link" href="/display" target="_blank" rel="noopener noreferrer"><Monitor size={18} /><span>TV display</span><ArrowRight size={14} /></a>}
          </nav>
          <div className="sidebar-bottom">
            <div className="sidebar-user"><ProfileAvatarButton session={session} onSession={onSession} small /><span><strong>{session.name}</strong><small>{manager ? 'Plan editor · Manager' : 'Plan editor · Employee'}</small></span><button className="icon-button" aria-label="Sign out" onClick={logout}><LogOut size={17} /></button></div>
          </div>
        </>
      ) : (
        <>
          <div className="nav-caption">WORKSPACE</div><nav className="workspace-primary-nav" aria-label="Task delivery">{navigation.map(([key, label, Icon, pages]) => <RouteLink key={key} href={workspacePath('delivery', key)} aria-current={pages.includes(page) ? 'page' : undefined} className={`nav-item ${pages.includes(page) ? 'nav-active' : ''}`} onNavigate={() => navigate(key)}><Icon size={20} /><span>{label}<small>{key === 'overview' ? 'Progress & priorities' : key === 'tasks' ? 'Planned tasks & extra work' : 'Approvals & team progress'}</small></span>{key === 'reviews' && data.reviews.length > 0 && <span className="nav-count">{data.reviews.length}</span>}</RouteLink>)}</nav>
          <div className="workspace-nav-divider" /><div className="nav-caption">PERFORMANCE & REPORTS</div><nav aria-label="Performance and reports">{canFeature(session, 'documents') && <RouteLink className={`nav-item workspace-utility-link ${page === 'documents' ? 'nav-active' : ''}`} aria-current={page === 'documents' ? 'page' : undefined} href={workspacePath('delivery', 'documents')} onNavigate={() => navigate('documents')}><FolderOpen size={18} /><span>Evaluation documents</span></RouteLink>}{canFeature(session, 'incidents') && <RouteLink className={`nav-item workspace-utility-link ${page === 'incidents' ? 'nav-active' : ''}`} aria-current={page === 'incidents' ? 'page' : undefined} href={workspacePath('delivery', 'incidents')} onNavigate={() => navigate('incidents')}><AlertTriangle size={18} /><span>Service incidents</span></RouteLink>}{canFeature(session, 'monthly_kpi') && <RouteLink className={`nav-item workspace-utility-link ${page === 'results' ? 'nav-active' : ''}`} aria-current={page === 'results' ? 'page' : undefined} href="/delivery/results" onNavigate={() => navigate('results')}><Target size={18} /><span>Monthly KPI Results</span></RouteLink>}{canFeature(session, 'tv_display', session.workspaces?.some(role => ['hof', 'manager'].includes(role))) && <a className="nav-item workspace-utility-link" href="/display" target="_blank" rel="noopener noreferrer"><Monitor size={18} /><span>TV display</span><ArrowRight size={14} /></a>}</nav>
          {onHof && <><div className="workspace-nav-divider" /><RouteLink className="nav-item workspace-utility-link" href="/hof/overview" onNavigate={onHof}><ArrowLeft size={18} /><span>HOF dashboard</span></RouteLink></>}<div className="sidebar-bottom"><div className="sidebar-tip"><span className="tip-icon"><CheckCircle2 size={23} /></span><strong>Work. Review. Deliver.</strong><p>Manage your tasks in My work. Approve team submissions in Team & reviews.</p></div><div className="sidebar-user"><ProfileAvatarButton session={session} onSession={onSession} small /><span><strong>{session.name}</strong><small>{manager ? 'Manager' : onHof ? 'Head of function' : 'Employee'}</small></span><button className="icon-button" aria-label="Sign out" onClick={logout}><LogOut size={17} /></button></div></div>
        </>
      )}
    </aside>
    </>}
    <div className={embedded ? 'delivery-embedded-content' : 'workspace'}>{!embedded && <header className="topbar"><div className="breadcrumb"><button className="icon-button mobile-menu" aria-label="Open navigation" onClick={() => setMobile(true)}><Menu size={22} /></button><span>CPSTL</span><ChevronRight size={14} /><strong>Task delivery</strong></div><div className="topbar-right"><button className="text-button" onClick={refresh}>Refresh</button><ProfileAvatarButton session={session} onSession={onSession} small /></div></header>}<Content className={embedded ? 'delivery-embedded-main' : undefined}>
      {page === 'documents' ? <Suspense fallback={viewFallback}><EvaluationDocumentsWorkspace session={session} embedded /></Suspense> : page === 'incidents' ? <Suspense fallback={viewFallback}><IncidentWorkspace session={session} embedded /></Suspense> : page === 'extra' ? <Suspense fallback={viewFallback}><ExtraWorkWorkspace title="My work" session={session} plannedHref="/delivery/tasks" onPlanned={() => navigate('tasks')} onScorecard={canFeature(session, 'scorecard') ? () => setScorecard({ id: session.id, name: session.name }) : undefined} notificationTarget={notificationTarget} /></Suspense> : ['personal', 'results'].includes(page) ? <Suspense fallback={viewFallback}>{page === 'personal' ? <PersonalAllocationWorkspace session={session} embedded navigationGuard={allocationGuard} onBack={() => navigate(defaultDeliveryPage(session))} /> : <MonthlyKpiWorkspace session={session} embedded notificationTarget={notificationTarget} />}</Suspense> : <>
      {((!hideHeader && !embedded) || showWorkHero) && workPages.includes(page) ? (
        <section className="ew-hero" aria-label="My planned work overview" style={{ marginBottom: 18 }}>
          <div className="ew-hero-top">
            <div className="ew-hero-copy">
              <div className="ew-eyebrow-row">
                <span className="bento-hero-eyebrow"><span className="bento-hero-dot" />CPSTL · Personal Planned Work</span>
                {data.departments.length === 1 && (
                  <span className="ew-dept-chip"><Building2 size={12} />{data.departments[0].name}</span>
                )}
                <span className="ew-dept-chip"><CalendarDays size={12} />{year === 'all' ? (personalYear || 'All years') : year}</span>
              </div>
              <h1>My work</h1>
              <p className="ew-hero-sub">Track your planned KPA responsibilities, submit progress with evidence, and monitor your confirmed score.</p>
            </div>

            <div className="ew-hero-actions">
              {canFeature(session, 'extra_work') && (
                <nav className="ew-category-switch" aria-label="Work category">
                  <span className="is-active" aria-current="page">Planned work</span>
                  <RouteLink href={extraHref} onNavigate={() => (onExtra ? onExtra() : navigate('extra'))}>Extra work</RouteLink>
                </nav>
              )}
              {onOpenSummary && (
                <button type="button" className="ew-hero-btn" onClick={onOpenSummary}>
                  <FileCheck2 size={14} /> Dept summary &amp; freeze
                </button>
              )}
              {canFeature(session, 'scorecard') && (
                <button type="button" className="ew-hero-btn" onClick={() => setScorecard({ id: session.id, name: session.name })}>
                  <FileDown size={14} /> Scorecard PDF
                </button>
              )}
              <button type="button" className="ew-hero-btn" disabled={loading} onClick={refresh}>
                <RefreshCw size={14} /> Refresh
              </button>
            </div>
          </div>

          <div className="ew-metrics" aria-label="Planned work summary">
            <div className="ew-metric">
              <div className="ew-metric-head"><span>My overall completion</span><Target size={14} /></div>
              <div className="ew-metric-val">
                <strong>{personalScore?.current ? `${Number(Number(personalScore.confirmed_completion).toFixed(1))}%` : '—'}</strong>
                <small>{personalScore ? `${personalScore.responsibility_count} KPAs` : `${tasks.length} tasks`}</small>
              </div>
              <div className="ew-metric-bar">
                <span style={{ width: `${personalScore?.current ? Math.min(100, Math.max(0, Number(personalScore.confirmed_completion))) : 0}%` }} />
              </div>
            </div>

            <div className="ew-metric">
              <div className="ew-metric-head"><span>My active tasks</span><ClipboardList size={14} /></div>
              <div className="ew-metric-val">
                <strong>{tasks.length}</strong>
                <small>{myOpCount} operational · {myDelCount} delivery</small>
              </div>
            </div>

            <div className="ew-metric">
              <div className="ew-metric-head"><span>Schedule timeliness</span><Clock3 size={14} /></div>
              <Timeliness value={personalScore?.timeliness} compact />
            </div>
          </div>
        </section>
      ) : !hideHeader ? (
        <div className="page-heading page-heading-compact delivery-page-heading"><div><h1>{heading}</h1></div><div className="heading-actions">{!embedded && canFeature(session, 'scorecard') && <button type="button" className="btn btn-secondary" onClick={() => setScorecard({ id: session.id, name: session.name })}><FileDown size={16} />Scorecard PDF</button>}{embedded && <button className="btn btn-secondary" disabled={loading} onClick={refresh}>Refresh reviews</button>}</div></div>
      ) : null}
      {error && <div className="load-error"><ErrorBox error={error} /><button className="btn btn-secondary" onClick={refresh}>Retry</button></div>}
      {loading ? <div className="content-loading"><LoaderCircle className="spin" /><p>Loading your delivery workspace…</p></div> : !error && <>
        {!embedded && !workPages.includes(page) && sectionTabs.length > 0 && <nav className="workspace-section-tabs" aria-label="Team and review views">{sectionTabs.map(([key, label, Icon, count]) => <RouteLink key={key} href={workspacePath('delivery', key)} aria-current={page === key ? 'page' : undefined} className={page === key ? 'is-active' : ''} onNavigate={() => navigate(key)}><Icon size={17} /><span>{label}</span><small>{count}</small></RouteLink>)}</nav>}
        {page === 'overview' && personalScore && <section className="delivery-personal-summary" aria-label="Personal performance">
          <article className="delivery-completion-card"><div className="delivery-summary-label"><span><Target size={17} />MY OVERALL COMPLETION</span><span className="delivery-year-chip">{personalYear}</span></div><div className="delivery-summary-score"><strong>{personalScore.current ? Number(Number(personalScore.confirmed_completion).toFixed(2)) : '—'}{personalScore.current && <span>%</span>}</strong><span>{personalScore.current ? 'Confirmed work completion' : 'Allocation needs attention'}</span></div><div className="delivery-summary-track"><span style={{ width: `${personalScore.current ? Math.min(100, Math.max(0, Number(personalScore.confirmed_completion))) : 0}%` }} /></div><p><CheckCircle2 size={14} />Independent score from your own plan</p><Timeliness value={personalScore.timeliness} compact /></article>
          <article className="delivery-summary-detail"><span className="delivery-summary-icon"><ClipboardList size={21} /></span><small>MY ACTIVE TASKS</small><strong>{tasks.length}</strong><p>{myOpCount} operational · {myDelCount} delivery ({personalScore.responsibility_count} KPAs)</p></article>
          {showTeam && teamSummary.length > 0 ? (
            <article className="delivery-summary-detail delivery-summary-allocation"><span className="delivery-summary-icon"><Users size={21} /></span><small>MY TEAM AVERAGE</small><strong>{teamAvgScore}<span>%</span></strong><p>{teamSummary.length} staff · {teamTasks.length} tasks{reviews.length > 0 ? ` · ${reviews.length} awaiting review` : ''}</p></article>
          ) : (
            <article className="delivery-summary-detail delivery-summary-allocation"><span className="delivery-summary-icon"><Target size={21} /></span><small>PERSONAL ALLOCATION</small><strong>100<span>%</span></strong><p>Share of assigned work</p></article>
          )}
        </section>}
        {page === 'overview' && !personalScore && showTeam && teamSummary.length > 0 && <section className="stats-grid" aria-label="Team performance summary">
          {[
            ['My team', String(teamSummary.length).padStart(2, '0'), 'Active staff reporting under you', Users, 'blue'],
            ['Team avg score', `${teamAvgScore}%`, `Independent avg across ${teamSummary.length} plans`, Target, 'mint'],
            ['Active team tasks', String(teamTasks.length).padStart(2, '0'), `${teamOpCount} operational · ${teamDelCount} delivery`, ClipboardList, 'lilac'],
            ['Needs my review', String(reviews.length).padStart(2, '0'), reviews.length > 0 ? 'Waiting for your marks' : `${teamCompletedCount} tasks at 100%`, CheckCircle2, 'sand'],
          ].map(([label, value, caption, Icon, tone]) => (
            <article className="stat" key={label}>
              <div className="stat-top"><span>{label}</span><span className={`stat-icon ${tone}`}><Icon size={19} /></span></div>
              <strong>{value}</strong>
              <small><span className={`tiny-dot ${tone}`} />{caption}</small>
            </article>
          ))}
        </section>}
        {(!embedded || showWorkHero) && workPages.includes(page) ? (
          <div className="ew-surface" style={{ marginBottom: 18 }}>
            <div className="ew-toolbar">
              {sectionTabs.length > 0 && (
                <div className="ew-toolbar-top">
                  <nav className="ew-tabs" aria-label="My work views">
                    {sectionTabs.map(([key, label, , count]) => (
                      <RouteLink key={key} href={workspacePath('delivery', key)} aria-current={page === key ? 'page' : undefined} className={`ew-tab-btn ${page === key ? 'is-active' : ''}`} style={{ textDecoration: 'none' }} onNavigate={() => navigate(key)}>
                        <span>{label}</span>
                        <span className="ew-tab-count">{count}</span>
                      </RouteLink>
                    ))}
                  </nav>
                </div>
              )}
              <div className="ew-filter-row">
                <label className="ew-search">
                  <Search size={15} />
                  <input aria-label="Search delivery work" placeholder="Search tasks, activities or people…" value={query} onChange={e => setQuery(e.target.value)} />
                  {query && (
                    <button type="button" className="icon-button" aria-label="Clear search" onClick={() => setQuery('')} style={{ padding: 2 }}>
                      <X size={13} />
                    </button>
                  )}
                </label>
                <select className="ew-select" aria-label="Delivery year" value={year} onChange={e => setYear(e.target.value)}>
                  <option value="all">All years</option>
                  {years.map(value => <option key={value} value={value}>{value}</option>)}
                </select>
                {page === 'tasks' && (
                  <select className="ew-select" aria-label="Task status" value={status} onChange={e => setStatus(e.target.value)}>
                    <option value="all">All task statuses</option>
                    {Object.entries(statuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                  </select>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="delivery-filters"><span className="delivery-filter-label"><ClipboardList size={16} />Find your work</span><input aria-label="Search delivery work" placeholder="Search tasks, activities or people…" value={query} onChange={e => setQuery(e.target.value)} /><select aria-label="Delivery year" value={year} onChange={e => setYear(e.target.value)}><option value="all">All years</option>{years.map(value => <option key={value}>{value}</option>)}</select>{page === 'tasks' && <select aria-label="Task status" value={status} onChange={e => setStatus(e.target.value)}><option value="all">All task statuses</option>{Object.entries(statuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>}</div>
        )}
        {page === 'overview' && showTeam && teamSummary.length > 0 && (
          <section className="panel delivery-team-leaderboard" aria-label="My team performance">
            <div className="panel-heading">
              <div>
                <h2>My team performance <span className="count-label">{teamSummary.length} people · {teamTasks.length} tasks</span></h2>
                <p>Inspect what each team member has done, give marks on submissions, or deduct marks directly (each score stays independent)</p>
              </div>
              <button type="button" className="btn btn-primary btn-small" onClick={() => navigate('team')}>
                <Users size={15} />Open team progress<ArrowRight size={14} />
              </button>
            </div>
            <div className="delivery-staff-list">
              {teamSummary.map(member => (
                <article className="delivery-staff-row" key={member.id}>
                  <div className="delivery-staff-identity">
                    <Avatar name={member.name} src={member.avatar_url} />
                    <div>
                      <strong>{member.name}</strong>
                      <small>{member.employee_number ? `EPF ${member.employee_number}` : 'Team member'}{member.designation ? ` · ${member.designation}` : ''}</small>
                    </div>
                  </div>
                  <div className="delivery-staff-tasks-meta">
                    <span><strong>{member.total}</strong> tasks</span>
                    <small>{member.operational} operational · {member.delivery} delivery{member.pending > 0 ? ` · ${member.pending} awaiting review` : ''}</small>
                  </div>
                  <div className="delivery-staff-score">
                    <div className="delivery-staff-score-head">
                      <span>Live score</span>
                      <strong>{member.liveScore.toFixed(2)}%</strong>
                    </div>
                    <div className="delivery-staff-bar"><i style={{ width: `${Math.min(100, Math.max(0, member.liveScore))}%` }} /></div>
                  </div>
                  <div className="delivery-staff-actions">
                    <button type="button" className="btn btn-secondary btn-small" onClick={() => navigate('team', member.id)}>View tasks<ArrowRight size={13} /></button>
                    <button type="button" className="text-button" onClick={() => setScorecard({ id: member.id, name: member.name })}><FileDown size={14} />PDF</button>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}
        {page === 'overview' && (reviews.length > 0 || !showTeam) && <WorkFocus items={showTeam ? focusItems.filter(item => item.id.startsWith('review-') || item.status === 'Changes requested') : focusItems} subtitle={showTeam ? 'Submissions awaiting your review and items needing changes' : 'Review requests, changes needed and your next delivery deadlines'} />}
        {page === 'overview' && <><DashboardCharts showProgressValues title={showTeam && teamSummary.length > 0 ? 'Team performance analytics' : 'My task analytics'} records={showTeam && teamSummary.length > 0 ? teamSummary.map(s => ({ id: `member-${s.id}`, label: s.employee_number ? `${s.name} (${s.employee_number})` : s.name, group: s.designation || 'Team', status: s.liveScore >= 80 ? 'On track (80%+)' : s.liveScore >= 50 ? 'In progress (50–79%)' : 'Early progress (<50%)', reported: s.avgReported, approved: s.liveScore })) : tasks.map(t => ({ id: t.id, label: t.title, group: t.parent?.kpa_category || department(t.parent.department_id), status: statuses[t.status], reported: Number(t.reported_progress), approved: Number(t.confirmed_progress || 0) }))} /><details className="reporting-details" onToggle={e => setChartOpen(e.currentTarget.open)}><summary><Network size={19} /><span><strong>My reporting connections</strong><small>Explore your team, designations and reporting managers</small></span><ChevronRight size={18} /></summary>{chartOpen && <Suspense fallback={viewFallback}><OrganizationChart /></Suspense>}</details></>}
        {page === 'tasks' && <PersonalPlanWork rows={(data.planned_work || []).filter(match)} reviewers={data.plan_reviewers || []} onSaved={saved} />}
        {embedded && page === 'tasks' && ownedPlanKpis.length > 0 && <details className="reporting-details" style={{ marginBottom: 18 }}><summary><Target size={18} /><span><strong>My published plan KPIs ({ownedPlanKpis.length})</strong><small>View your individual KPA weights, KPI measures and live progress</small></span><ChevronRight size={18} /></summary><div style={{ marginTop: 12 }}><OwnedPlanKpisPanel kpis={ownedPlanKpis} department={department} onTraceKpi={kpi => setTraceTarget({ planId: kpi.plan_id, kpiCode: kpi.kpi_code, title: kpi.kpa_title || kpi.kpi_title })} /></div></details>}
        {page === 'overview' ? <DeliveryShortcuts tasks={tasks} myOpCount={myOpCount} myDelCount={myDelCount} activities={delegatedActivities} reviews={reviews} teamCount={teamSummary.length} teamTaskCount={teamTasks.length} teamPendingCount={teamPendingCount} showTeam={showTeam} onNavigate={navigate} /> : page === 'kpis' ? <>
          <OwnedPlanKpisPanel kpis={ownedPlanKpis} department={department} onTraceKpi={kpi => setTraceTarget({ planId: kpi.plan_id, kpiCode: kpi.kpi_code, title: kpi.kpa_title || kpi.kpi_title })} />
          {(data.delegated_kpis.length > 0 || !ownedPlanKpis.length) && <KpiResponsibilities rows={data.delegated_kpis.filter(match)} person={person} department={department} onWork={navigate} onPersonal={() => navigate('personal')} onForward={kpi => setModal({ kind: 'forward', kpi })} />}
        </> : page === 'activities' ? <AssignedActivities rows={activities} allRows={data.managed} delegatedKpis={data.delegated_kpis} person={person} department={department} query={query.trim()} onAction={(kind, parent, task) => {
          if (kind === 'source-docs') setSourceDocsTarget({ workAssignmentId: parent.work_assignment_id ?? parent.id, taskId: parent.task_branch ? parent.id : null, activityTitle: parent.activity });
          else setModal(['breakdown', 'activity-owner'].includes(kind) ? { kind, parent } : { kind, task: { ...task, parent } });
        }} /> : page === 'team' ? <TeamWork key={`team-${effectiveTeamOwner}`} initialOwner={effectiveTeamOwner} allTasks={allTeamTasks} tasks={teamTasks} people={[...data.people, ...data.employees]} supervisedScores={data.supervised_scores || {}} person={person} department={department} query={query.trim()} onReview={task => setModal({ kind: 'review', task })} onSetScore={task => setModal({ kind: 'score', task })} onDeduct={task => setModal({ kind: 'deduct', task })} onSourceDocs={task => setSourceDocsTarget({ workAssignmentId: task.parent?.work_assignment_id ?? task.parent?.id ?? task.assignment_id, taskId: task.id, activityTitle: task.title })} onHistory={task => setModal({ kind: 'history', task })} onScorecard={member => setScorecard(member)} /> : <section className="panel"><div className="panel-heading"><div><h2>{page === 'reviews' ? 'Awaiting your review' : 'Tasks assigned to me'} <span className="count-label">{page === 'reviews' ? reviews.length : tasks.length}</span></h2><p>{page === 'reviews' ? 'Review work assigned by you and confirm its completion' : 'Grouped by KPA — open a KPA to view and submit its tasks'}</p></div></div>{!(page === 'reviews' ? reviews : tasks).length ? <Empty icon={page === 'reviews' ? CheckCircle2 : ClipboardList} title={page === 'reviews' ? 'No submissions awaiting your review' : 'No tasks in this scope'} text={page === 'reviews' ? 'Completed work appears here after the task owner submits it.' : 'Your manager will allocate tasks to you from their assigned activities.'} /> : <GroupedTaskList tasks={page === 'reviews' ? reviews : tasks} ownedPlanKpis={data.owned_plan_kpis || []} reviewing={page === 'reviews'} person={person} department={department} submissionsFor={submissionsFor} searchQuery={query} onTaskAction={(kind, task) => {
          if (kind === 'source-docs') setSourceDocsTarget({ workAssignmentId: task.parent?.work_assignment_id ?? task.parent?.id ?? task.assignment_id, taskId: task.id, activityTitle: task.title });
          else if (kind === 'breakdown') setModal({ kind, parent: { ...task.parent, id: task.id, version: task.version, activity: task.title, task_branch: true, tasks: task.children, breakdown_locked: task.breakdown_locked || !task.can_divide } });
          else setModal({ kind, task });
        }} />}</section>}
        <InfoDetails title="About approval & completion"><div className="form-note"><CheckCircle2 size={18} /><span><strong>Approval drives confirmed completion.</strong> Timeliness: on time 100%; 1-3 days late 90%; 4-7 days 75%; over 7 days 50%. Tasks without deadlines are excluded. Confirmed child work adds its assigned weight to each parent. HOF own work is confirmed by its owner. Other work requires its assigning reviewer’s approval. This measures work completion, separate from KPI outcome scoring.</span></div></InfoDetails>
      </>}
      </>}
      {!embedded && <footer className="workspace-footer"><span>CPSTL Performance Management</span><span>Ceylon Petroleum Storage Terminals Limited</span></footer>}
    </Content></div>
    {modal && <Modal className="delivery-modal" icon={modal.kind === 'breakdown' ? Users : modal.kind === 'progress' ? Target : modal.kind === 'submit' ? Send : modal.kind === 'review' ? FileCheck2 : modal.kind === 'score' ? SlidersHorizontal : modal.kind === 'deduct' ? MinusCircle : ClipboardList} title={modal.kind === 'activity-owner' ? 'Assign activity' : modal.kind === 'forward' ? (modal.kpi?.forwarded_handoff_id ? 'Edit KPI assignment' : 'Assign full KPI') : modal.kind === 'breakdown' ? 'Activity task breakdown' : modal.kind === 'deadline' ? 'Approve deadline extension' : modal.kind === 'progress' ? 'Update reported progress' : modal.kind === 'submit' ? 'Submit completed work' : modal.kind === 'review' ? 'Review task submission' : modal.kind === 'score' ? 'Update task marks (%)' : modal.kind === 'deduct' ? 'Deduct marks' : 'Evidence & review history'} subtitle={modal.kpi?.kpi_title || modal.parent?.activity || modal.task?.title} onClose={() => setModal(null)}>{modal.kind === 'activity-owner' ? <ActivityAssignmentForm parent={modal.parent} data={data} session={session} onClose={() => setModal(null)} onSaved={saved} /> : modal.kind === 'forward' ? <KpiHandoffForm kpi={modal.kpi} people={data.employees} onClose={() => setModal(null)} onSaved={saved} /> : modal.kind === 'breakdown' ? <BreakdownForm parent={modal.parent} data={data} session={session} onClose={() => setModal(null)} onSaved={saved} /> : modal.kind === 'score' ? <SupervisorScoreForm task={modal.task} person={person} onClose={() => setModal(null)} onSaved={saved} /> : modal.kind === 'deduct' ? <SupervisorDeductForm task={modal.task} person={person} onClose={() => setModal(null)} onSaved={saved} /> : modal.kind === 'history' ? <><SubmissionHistory rows={submissionsFor(modal.task)} person={person} /><div className="modal-footer"><button className="btn btn-secondary" onClick={() => setModal(null)}>Close</button></div></> : <TaskAction kind={modal.kind} task={modal.task} submissions={submissionsFor(modal.task)} person={person} onClose={() => setModal(null)} onSaved={saved} />}</Modal>}
    {scorecard && <Suspense fallback={null}><ScorecardModal ownerId={Number(scorecard.id)} ownerName={scorecard.name} initialYear={personalYear || new Date().getFullYear()} onClose={() => setScorecard(null)} /></Suspense>}
    {sourceDocsTarget && <Suspense fallback={null}><SourceDocumentUploadModal workAssignmentId={sourceDocsTarget.workAssignmentId} taskId={sourceDocsTarget.taskId} activityTitle={sourceDocsTarget.activityTitle} onClose={() => setSourceDocsTarget(null)} onUploaded={msg => setToast(msg || 'Source documents updated.')} /></Suspense>}
    {traceTarget && <Suspense fallback={null}><KpiTraceModal planId={traceTarget.planId} kpiCode={traceTarget.kpiCode} title={traceTarget.title} onClose={() => setTraceTarget(null)} onScorecard={member => setScorecard(member)} /></Suspense>}
    {toast && <div className="toast" role="status"><CheckCircle2 size={18} /><span>{toast}</span><button className="icon-button" aria-label="Dismiss notification" onClick={() => setToast('')}><X size={15} /></button></div>}
  </div>;
}

function SupervisorScoreForm({ task, person, onClose, onSaved }) {
  const currentMarks = Number(task.confirmed_progress || 0);
  const [score, setScore] = useState(String(currentMarks));
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const isOp = task.parent?.execution_mode === 'operational';
  const numScore = Number(score);
  const validScore = score !== '' && Number.isFinite(numScore) && numScore >= 0 && numScore <= 100;

  async function submit(event) {
    event.preventDefault();
    if (!validScore) return;
    setSaving(true);
    setError(null);
    try {
      const result = await request(`/delivery/tasks/${task.id}/supervisor-score`, {
        method: 'POST',
        body: {
          score: numScore,
          reason: reason.trim() || null,
        },
      });
      await onSaved(result.message || `Task marks updated to ${numScore}%.`);
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="delivery-form" onSubmit={submit}>
      <div className="modal-body" style={{ padding: '28px 34px' }}>
        <div className="form-note" style={{ marginTop: 0, marginBottom: 22 }}>
          <SlidersHorizontal size={18} />
          <span>
            <strong>{person(task.assignee_id)}</strong> · {isOp ? 'Operational / SLA task' : 'Delivery task'} · Current marks: <strong>{currentMarks}%</strong>.
            You can increase or adjust marks (0%–100%). Updates only this person’s score.
          </span>
        </div>
        <ErrorBox error={error} />
        <Field label="Marks (%)" required error={error?.errors?.score?.[0]}>
          <input type="number" required min="0" max="100" step="0.01" value={score} onChange={e => setScore(e.target.value)} />
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
            {[0, 25, 50, 75, 100].map(preset => (
              <button
                key={preset}
                type="button"
                className={`btn btn-small ${Number(score) === preset ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setScore(String(preset))}
              >
                {preset}%
              </button>
            ))}
          </div>
        </Field>
        <div style={{ marginBottom: 0 }}>
          <Field label="Remarks / reason (optional)" error={error?.errors?.reason?.[0]}>
            <textarea rows={2} maxLength={2000} placeholder="Optional note — leave blank if not needed" value={reason} onChange={e => setReason(e.target.value)} />
          </Field>
        </div>
      </div>
      <div className="modal-footer" style={{ padding: '18px 34px' }}>
        <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
        <button type="submit" className="btn btn-primary" disabled={saving || !validScore}>
          <CheckCircle2 size={16} />{saving ? 'Saving…' : `Save ${validScore ? numScore : 0}%`}
        </button>
      </div>
    </form>
  );
}

function SupervisorDeductForm({ task, person, onClose, onSaved }) {
  const [title, setTitle] = useState('');
  const [pct, setPct] = useState('10');
  const [severity, setSeverity] = useState('medium');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const isOp = task.parent?.execution_mode === 'operational';
  const currentMarks = Number(task.confirmed_progress || 0);
  const workAssignmentId = Number(task.parent?.work_assignment_id ?? task.parent?.id ?? task.assignment_id);

  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const result = await request('/incidents/direct-deduction', {
        method: 'POST',
        body: {
          work_assignment_id: workAssignmentId,
          target_task_id: Number(task.id),
          target_user_id: Number(task.assignee_id),
          title: title.trim(),
          deduction_pct: Number(pct),
          deduction_reason: reason.trim(),
          severity,
        },
      });
      await onSaved(result.message || 'Performance deduction recorded and score updated.');
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="delivery-form" onSubmit={submit}>
      <div className="modal-body" style={{ padding: '28px 34px' }}>
        <div className="form-note" style={{ marginTop: 0, marginBottom: 22 }}>
          <MinusCircle size={18} />
          <span>
            <strong>{person(task.assignee_id)}</strong> · {isOp ? 'Operational / SLA task' : 'Approved delivery task'} · Current marks: <strong>{currentMarks}%</strong>.
            This deducts marks only from this person’s task (does not roll up to supervisor KPIs).
          </span>
        </div>
        <ErrorBox error={error} />
        <Field label="Short title / issue" required error={error?.errors?.title?.[0]}>
          <input required maxLength={300} placeholder="e.g. Missed SLA response window or incomplete check" value={title} onChange={e => setTitle(e.target.value)} />
        </Field>
        <div className="form-grid" style={{ gap: 18 }}>
          <Field label="Deduct marks (%)" required error={error?.errors?.deduction_pct?.[0]}>
            <input type="number" required min="0.01" max="100" step="0.01" value={pct} onChange={e => setPct(e.target.value)} />
          </Field>
          <Field label="Severity" required error={error?.errors?.severity?.[0]}>
            <select value={severity} onChange={e => setSeverity(e.target.value)}>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="critical">Critical</option>
            </select>
          </Field>
        </div>
        <Field label="Reason / supervisor remarks" required error={error?.errors?.deduction_reason?.[0]}>
          <textarea required rows={3} maxLength={2000} placeholder="Explain clearly why these marks are being deducted…" value={reason} onChange={e => setReason(e.target.value)} />
        </Field>
      </div>
      <div className="modal-footer" style={{ padding: '18px 34px' }}>
        <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
        <button type="submit" className="btn btn-primary" disabled={saving || !title.trim() || !reason.trim()}>
          <MinusCircle size={16} />{saving ? 'Recording…' : `Deduct ${pct || 0}%`}
        </button>
      </div>
    </form>
  );
}

function DeliveryShortcuts({ tasks, myOpCount, myDelCount, activities, reviews, teamCount, teamTaskCount, teamPendingCount, showTeam, onNavigate }) {
  const items = [
    ['tasks', 'My work', tasks.length ? `${tasks.length} tasks · ${myOpCount} op / ${myDelCount} del` : 'No personal tasks yet', 'Update progress and submit your own completed work.', ClipboardList],
    ...(showTeam ? [['team', 'Team progress', `${teamCount} people · ${teamTaskCount} tasks`, 'Inspect your team’s tasks, give marks, or deduct marks.', Users]] : []),
    ...(showTeam ? [['reviews', 'Needs my review', `${reviews.length} awaiting review${teamPendingCount > reviews.length ? ` (${teamPendingCount} in team)` : ''}`, 'Approve submitted work and give marks.', CheckCircle2]] : []),
    ...(activities.length > 0 ? [['activities', 'Assigned activities', `${activities.length} activit${activities.length === 1 ? 'y' : 'ies'} in this view`, 'Set task owners, deadlines and weights.', Target]] : []),
  ];
  return <section className="workspace-shortcuts" aria-label="Continue your work">{items.map(([key, title, count, description, Icon]) => <RouteLink key={key} href={workspacePath('delivery', key)} onNavigate={() => onNavigate(key)}><span className="workspace-shortcut-icon"><Icon size={22} /></span><div><small>{count}</small><h3>{title}</h3><p>{description}</p></div><ArrowRight size={18} /></RouteLink>)}</section>;
}




