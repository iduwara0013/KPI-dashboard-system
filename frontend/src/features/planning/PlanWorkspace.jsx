import PlanOverview from './PlanOverview.jsx';
import PlansDirectory from './PlansDirectory.jsx';
import ExtraWorkWorkspace from '../delivery/ExtraWorkWorkspace.jsx';
import { registerNavigationGuard } from '../../services/navigationGuard.js';
import OrganizationChart from '../organization/OrganizationChart.jsx';
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, ArrowLeft, ArrowRight, BarChart3, Building2, CalendarDays, Check, CheckCircle2,
  ChevronRight, ChevronsDownUp, ChevronsUpDown, CircleHelp, ClipboardList, Copy, FileCheck2,
  FileDown, FileSpreadsheet, FolderOpen, FolderTree, History, LayoutDashboard, LoaderCircle, LogOut,
  Menu, Monitor, Plus, Save, Search, Send, ShieldCheck, Target, Trash2, Users, X,
} from 'lucide-react';
import { request } from '../../services/api.js';
import { randomUuid } from '../../services/randomId.js';
import { InfoDetails, Avatar, Badge, Brand, Empty, ErrorBox, Field, Modal, RouteLink } from '../../components/ui.jsx';
import { ProfileAvatarButton } from '../../components/ProfilePhotoControl.jsx';
import WorkspaceSwitcher, { canFeature, isHybridPlanDelivery } from '../../components/WorkspaceSwitcher.jsx';
import './planning.css';
import './plan-detail.css';
import { PublishedSubActivities } from './SubActivities.jsx';
import MonthlyKpiWorkspace from '../kpi/MonthlyKpiWorkspace.jsx';
import IncidentWorkspace from '../incidents/IncidentWorkspace.jsx';
import EvaluationDocumentsWorkspace from '../documents/EvaluationDocumentsWorkspace.jsx';
import DepartmentSummaryModal from '../reports/DepartmentSummaryModal.jsx';
import { workspacePath } from '../../app/workspaceRoutes.js';

const ScorecardModal = lazy(() => import('../scorecard/ScorecardModal.jsx'));

const emptyWorkspace = { plans: [], owners: [], departments: [], memberships: [], can_edit: false };
const sameId = (a, b) => String(a) === String(b);
const clone = value => structuredClone(value);
const percent = value => value === null || value === undefined || value === '' ? 'Not set' : `${Number((Number(value) * 100).toFixed(2))}%`;
const sumWeights = rows => rows.reduce((sum, row) => sum + Number(row.weight || 0), 0);
const ownerOf = (data, id) => data.owners.find(user => sameId(user.id, id));
const departmentOf = (data, id) => data.departments.find(dept => sameId(dept.id, id));
const departmentsForOwner = (data, ownerId) => data.departments.filter(dept =>
  data.memberships.some(m => sameId(m.user_id, ownerId) && sameId(m.department_id, dept.id)));
const dateLabel = value => value ? new Date(value.includes('Z') || value.includes('+') ? value : value.replace(' ', 'T') + 'Z').toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'Not published';
const recent = value => value && Date.now() - new Date(value.replace(' ', 'T') + (value.includes('Z') ? '' : 'Z')).getTime() < 3 * 86400000;
const newId = prefix => `${prefix}-${randomUuid().slice(0, 8).toUpperCase()}`;

export default function PlanWorkspace({ session, onSession, page, onPage, onWork, onNavigatePath, notificationTarget }) {
  const [data, setData] = useState(emptyWorkspace);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [year, setYear] = useState('all');
  const [status, setStatus] = useState('all');
  const [modal, setModal] = useState(null);
  const [deptSummary, setDeptSummary] = useState(false);
  const [scorecard, setScorecard] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState(null);
  const [mobileNav, setMobileNav] = useState(false);
  const [toast, setToast] = useState('');
  const leaving = useRef(false);
  const editor = session.system_role === 'plan_editor' || Boolean(session.access?.plan_editor);
  const hybrid = isHybridPlanDelivery(session);
  const isManager = Boolean(session.workspaces?.includes('manager'));
  const allowScorecard = canFeature(session, 'scorecard');
  const roleName = hybrid ? 'Plan editor · Employee' : editor ? 'Performance plan editor' : session.designation || 'Team member';

  async function refresh() {
    setError(null);
    try { const result = await request('/planning/workspace'); setData(result); return result; }
    catch (err) { setError(err); if (err.status === 401) onSession(null); throw err; }
    finally { setLoading(false); }
  }
  useEffect(() => { refresh().catch(() => {}); }, []);
  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(''), 4500); return () => clearTimeout(timer); }, [toast]);
  useEffect(() => {
    function preventLoss(e) { if (dirty && !leaving.current) { e.preventDefault(); e.returnValue = ''; } }
    window.addEventListener('beforeunload', preventLoss);
    return () => window.removeEventListener('beforeunload', preventLoss);
  }, [dirty]);

  useEffect(() => {
    if (!dirty) return;
    return registerNavigationGuard(action => setPending(() => action));
  }, [dirty]);
  function guard(action) { if (dirty) setPending(() => action); else action(); }
  function leave(path) {
    leaving.current = true;
    window.location.assign(path);
  }
  function navigate(next) {
    guard(() => {
      setDetail(null); setDirty(false); setModal(null); setMobileNav(false); setQuery(''); setStatus('all'); setYear('all');
      if (next !== page) {
        if (onPage) onPage(next);
        else leave(workspacePath('planning', next));
      }
    });
  }
  function goPath(path) {
    guard(() => {
      setDetail(null); setDirty(false); setModal(null); setMobileNav(false);
      if (onNavigatePath) onNavigatePath(path);
      else leave(path);
    });
  }
  async function openPlan(id, showHistory = false) {
    setDetailLoading(true); setError(null); setMobileNav(false);
    try { const result = await request(`/planning/plans/${id}`); setDetail(result); setDirty(false); if (showHistory) setModal({ kind: 'history' }); }
    catch (err) { setError(err); }
    finally { setDetailLoading(false); }
  }
  async function saved(id, message) {
    await openPlan(id);
    setToast(message);
    await refresh().catch(() => {});
  }
  async function logout() {
    try { await request('/logout', { method: 'POST' }); onSession(null); }
    catch (err) { setToast(err.message); }
  }
  const years = [...new Set(data.plans.map(plan => plan.year))].sort((a, b) => b - a);
  const navigation = [
    ['overview', 'Overview', LayoutDashboard, ['overview'], 'Planning health & priorities'],
    ['plans', editor ? 'Plans & history' : 'My plans & history', FolderTree, ['plans', 'history'], 'Plans, revisions & publication'],
    ...(editor && !hybrid && canFeature(session, 'extra_work') ? [
      ['extra', 'Extra work', ClipboardList, ['extra'], 'Department extra work'],
    ] : []),
  ];
  const employeeNavigation = hybrid ? [
    [workspacePath('delivery', 'overview'), 'My overview', LayoutDashboard, 'Progress & priorities'],
    [workspacePath('delivery', 'tasks'), 'My work', ClipboardList, 'Planned tasks & extra work'],
    ...(isManager ? [[workspacePath('delivery', 'reviews'), 'Team & reviews', Users, 'Approvals & team progress']] : []),
  ] : [];
  const currentSection = navigation.find(([, , , views]) => views.includes(page));

  return <div className="app-shell planning-shell plan-editor-shell">
    {mobileNav && <button className="nav-scrim" aria-label="Close navigation" onClick={() => setMobileNav(false)} />}
    <aside className={`sidebar ${mobileNav ? 'sidebar-open' : ''}`}>
      <RouteLink className="brand" href="/planning/overview" aria-label="CPSTL performance planning overview" onNavigate={() => navigate('overview')}><Brand /></RouteLink>
      <div className="workspace-label"><span className="workspace-dot" /> PERFORMANCE WORKSPACE</div><WorkspaceSwitcher session={session} active="planning" /><div className="nav-caption">{editor ? 'PLAN EDITOR' : 'MY PERFORMANCE'}</div>
      <nav className="workspace-primary-nav" aria-label="Performance planning">{navigation.map(([key, label, Icon, views, caption]) => <RouteLink key={key} href={workspacePath('planning', key)} aria-current={views.includes(page) ? 'page' : undefined} className={`nav-item ${views.includes(page) ? 'nav-active' : ''}`} onNavigate={() => navigate(key)}><Icon size={20} /><span>{label}<small>{caption}</small></span>{key === 'plans' && <span className="nav-count">{data.plans.length}</span>}</RouteLink>)}</nav>
      {hybrid && (
        <>
          <div className="workspace-nav-divider" />
          <div className="nav-caption">MY WORK</div>
          <nav className="workspace-primary-nav" aria-label="My employee work">
            {employeeNavigation.map(([href, label, Icon, caption]) => (
              <RouteLink key={href} href={href} className="nav-item" onNavigate={() => goPath(href)}>
                <Icon size={20} />
                <span>{label}<small>{caption}</small></span>
              </RouteLink>
            ))}
          </nav>
        </>
      )}
      <div className="workspace-nav-divider" /><div className="nav-caption">MEASUREMENT & REPORTS</div><nav aria-label="Planning reports">{canFeature(session, 'monthly_kpi') && <RouteLink className={`nav-item workspace-utility-link ${page === 'results' ? 'nav-active' : ''}`} aria-current={page === 'results' ? 'page' : undefined} href="/planning/results" onNavigate={() => navigate('results')}><BarChart3 size={18} /><span>Monthly KPI Results</span></RouteLink>}{canFeature(session, 'documents') && <RouteLink className={`nav-item workspace-utility-link ${page === 'documents' ? 'nav-active' : ''}`} aria-current={page === 'documents' ? 'page' : undefined} href="/planning/documents" onNavigate={() => navigate('documents')}><FolderOpen size={18} /><span>Evaluation documents</span></RouteLink>}{canFeature(session, 'incidents') && <RouteLink className={`nav-item workspace-utility-link ${page === 'incidents' ? 'nav-active' : ''}`} aria-current={page === 'incidents' ? 'page' : undefined} href="/planning/incidents" onNavigate={() => navigate('incidents')}><AlertTriangle size={18} /><span>Service incidents</span></RouteLink>}{hybrid && canFeature(session, 'tv_display', isManager) && <a className="nav-item workspace-utility-link" href="/display" target="_blank" rel="noopener noreferrer"><Monitor size={18} /><span>TV display</span><ArrowRight size={14} /></a>}{onWork && !hybrid && <button className="nav-item workspace-utility-link" onClick={() => guard(onWork)}><ArrowLeft size={18} /><span>Work dashboard</span></button>}</nav>
      <div className="sidebar-bottom">
        <div className="sidebar-user"><ProfileAvatarButton session={session} onSession={onSession} small /><span><strong>{session.name}</strong><small>{roleName}</small></span><button className="icon-button" title="Sign out" aria-label="Sign out" onClick={() => guard(logout)}><LogOut size={17} /></button></div>
      </div>
    </aside>
    <div className="workspace"><header className="topbar"><div className="breadcrumb"><button className="icon-button mobile-menu" aria-label="Open navigation" onClick={() => setMobileNav(true)}><Menu size={22} /></button><span>CPSTL</span><ChevronRight size={14} /><strong>{detail ? detail.plan.code : page === 'results' ? 'Monthly KPI Results' : page === 'documents' ? 'Evaluation documents' : page === 'incidents' ? 'Service incidents' : currentSection?.[1] || 'Performance planning'}</strong></div><div className="topbar-right"><span className="planning-role"><ShieldCheck size={14} />{editor ? 'Planning access' : 'Read-only access'}</span><button className="icon-button" aria-label="Open planning guide" onClick={() => setModal({ kind: 'guide' })}><CircleHelp size={20} /></button><span className="topbar-divider" /><ProfileAvatarButton session={session} onSession={onSession} small /></div></header>
      <main>
        {page === 'documents' ? <EvaluationDocumentsWorkspace session={session} embedded /> : page === 'incidents' ? <IncidentWorkspace session={session} embedded /> : page === 'extra' ? <ExtraWorkWorkspace session={session} plannedHref="/planning/plans" notificationTarget={notificationTarget} /> : page === 'results' ? <MonthlyKpiWorkspace session={session} embedded notificationTarget={notificationTarget} /> : <>
        {error && <div className="load-error"><ErrorBox error={error} /><button className="btn btn-secondary" onClick={() => refresh().catch(() => {})}>Retry</button></div>}
        {loading || detailLoading ? <div className="content-loading"><LoaderCircle className="spin" /><p>Opening performance plans…</p></div> : detail ? <PlanEditor key={`${detail.plan.id}-${detail.plan.revision}`} detail={detail} data={data} onDirty={setDirty} onBack={() => navigate('plans')} onSaved={saved} onHistory={() => setModal({ kind: 'history' })} onClone={() => setModal({ kind: 'clone', plan: detail.plan })} onScorecard={allowScorecard && detail.plan.owner_id ? () => setScorecard({ ownerId: Number(detail.plan.owner_id), ownerName: ownerOf(data, detail.plan.owner_id)?.name || '', year: detail.plan.year }) : undefined} /> : <>
          {page === 'overview' && (
            <PlanOverview
              session={session}
              data={data}
              editor={editor}
              years={years}
              onNavigate={navigate}
              onOpenPlan={id => openPlan(id, false)}
              onCreatePlan={() => setModal({ kind: 'create' })}
              onClonePlan={plan => setModal({ kind: 'clone', plan })}
              onOpenSummary={() => setDeptSummary(true)}
              orgChart={<OrganizationChart />}
            />
          )}
          {editor && !data.owners.length && <div className="form-note planning-owner-note"><Users size={20} /><span>To create a plan, add an active person to an active department.</span></div>}
          {page !== 'overview' && (
            <PlansDirectory
              page={page}
              data={data}
              editor={editor}
              years={years}
              query={query}
              onQueryChange={setQuery}
              year={year}
              onYearChange={setYear}
              status={status}
              onStatusChange={setStatus}
              onNavigate={navigate}
              onOpenPlan={(id, showHistory) => openPlan(id, showHistory)}
              onCreatePlan={() => setModal({ kind: 'create' })}
              onClonePlan={plan => setModal({ kind: 'clone', plan })}
              onRemovePlan={plan => setModal({ kind: 'remove', plan })}
              onOpenSummary={() => setDeptSummary(true)}
              onScorecard={allowScorecard ? (plan, owner) => setScorecard({ ownerId: Number(plan.owner_id), ownerName: owner?.name || '', year: plan.year }) : undefined}
            />
          )}
        </>}
        </>}
        <footer className="workspace-footer"><span><span className="footer-dot" /> CPSTL Performance Management</span><span>Ceylon Petroleum Storage Terminals Limited</span></footer>
      </main>
    </div>
    {modal?.kind === 'create' && <Modal className="person-modal" title="Create a personal plan" subtitle="Choose a department, assign an owner and set the performance year." onClose={() => setModal(null)}>
      <CreatePlanForm data={data} onClose={() => setModal(null)}
        onCreated={async id => { setModal(null); await saved(id, 'Draft plan created. Add its KPAs and targets.'); }} />
    </Modal>}
    {modal?.kind === 'clone' && <Modal className="person-modal" title="Clone performance plan" subtitle={`Source: ${modal.plan.code} · ${modal.plan.year}`} onClose={() => setModal(null)}>
      <ClonePlanForm plan={modal.plan} owners={data.owners} existingPlans={data.plans} onClose={() => setModal(null)}
        onCloned={async (id, message) => { setModal(null); await saved(id, message); }} />
    </Modal>}
    {modal?.kind === 'remove' && <RemovePlanDialog plan={modal.plan} onClose={() => setModal(null)} onRemoved={() => {
      setData(current => ({ ...current, plans: current.plans.filter(plan => plan.id !== modal.plan.id) }));
      setModal(null);
      setToast('Plan deleted.');
      refresh().catch(() => {});
    }} />}
    {modal?.kind === 'history' && detail && <Modal title="Plan revision history" subtitle={`${detail.plan.code} · ${detail.plan.title}`} onClose={() => setModal(null)}><VersionHistory versions={detail.versions} data={data} /><div className="modal-footer"><button className="btn btn-primary" onClick={() => setModal(null)}>Done <Check size={16} /></button></div></Modal>}
    {modal?.kind === 'guide' && <Modal title="Performance planning guide" subtitle="Draft, review and publish a complete personal plan." onClose={() => setModal(null)}><div className="modal-body help-content">{[
      ['01', 'Choose the plan owner and year', 'Select a person with an active department assignment. Keep one plan per person per year.'],
      ['02', 'Add KPAs and KPI targets', 'Allocate 100% across KPAs. Inside each KPA, allocate 100% across its KPIs. Targets and weights are separate fields.'],
      ['03', 'Define supporting activities', 'Give each activity an agreed share of its parent KPI. Activity weights inside each KPI total 100%.'],
      ['04', 'Save and publish', 'Drafts can be incomplete. Publish after validation. Plan owners see the last published version while a new revision is being prepared.'],
    ].map(([number, title, text]) => <div className="help-step" key={number}><span>{number}</span><div><h3>{title}</h3><p>{text}</p></div></div>)}<div className="form-note"><History size={18} /><span>Each saved change keeps a revision history. Recent item changes are highlighted for three days.</span></div></div><div className="modal-footer"><button className="btn btn-primary" onClick={() => setModal(null)}>Got it <Check size={16} /></button></div></Modal>}
    {pending && <Modal title="Leave your unsaved changes?" subtitle="Your last saved draft will remain available." onClose={() => setPending(null)}><div className="modal-body"><p className="confirm-copy">You have changes that have not been saved. Stay here to save them, or discard these edits and continue.</p></div><div className="modal-footer"><button className="btn btn-secondary" onClick={() => setPending(null)}>Keep editing</button><button className="btn btn-primary" onClick={() => { const action = pending; setPending(null); setDirty(false); action(); }}>Discard edits</button></div></Modal>}
    {deptSummary && data.departments.length > 0 && <DepartmentSummaryModal departments={data.departments} initialDepartmentId={data.departments[0].id} initialYear={years[0] || new Date().getFullYear()} onClose={() => setDeptSummary(false)} />}
    {scorecard && <Suspense fallback={null}><ScorecardModal ownerId={scorecard.ownerId} ownerName={scorecard.ownerName} initialYear={scorecard.year} onClose={() => setScorecard(null)} /></Suspense>}
    {toast && <div className="toast" role="status"><CheckCircle2 size={18} /><span>{toast}</span><button className="icon-button" aria-label="Dismiss notification" onClick={() => setToast('')}><X size={15} /></button></div>}
  </div>;
}

function OwnerCombobox({
  owners,
  value,
  onChange,
  disabled = false,
  disabledIds = null,
  disabledLabel = 'Already assigned',
  placeholder = 'Type EPF number or name (e.g. 16502)…',
}) {
  const selected = owners.find(o => String(o.id) === String(value)) || null;
  const formatOwner = o => (o ? `${o.employee_number ? `${o.employee_number} · ` : ''}${o.name}` : '');
  const [query, setQuery] = useState(() => formatOwner(selected));
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const containerRef = useRef(null);

  useEffect(() => {
    setQuery(formatOwner(selected));
  }, [selected?.id, selected?.name, selected?.employee_number]);

  useEffect(() => {
    if (!open) return undefined;
    function handleOutside(event) {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setOpen(false);
        if (selected) setQuery(formatOwner(selected));
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open, selected]);

  const matches = useMemo(() => {
    const raw = query.trim().toLowerCase();
    // If the input matches the currently selected display text, show all options when opened.
    const isExactSelected = selected && raw === formatOwner(selected).toLowerCase();
    const q = isExactSelected ? '' : raw;
    const list = owners.filter(o => {
      if (!q) return true;
      const epf = String(o.employee_number || '').toLowerCase();
      const name = String(o.name || '').toLowerCase();
      const desig = String(o.designation || '').toLowerCase();
      return epf.includes(q) || name.includes(q) || desig.includes(q) || `${epf} ${name}`.includes(q);
    });
    return list.sort((a, b) => {
      if (q) {
        const ae = String(a.employee_number || '').toLowerCase();
        const be = String(b.employee_number || '').toLowerCase();
        const aExact = ae === q ? 0 : ae.startsWith(q) ? 1 : ae.includes(q) ? 2 : 3;
        const bExact = be === q ? 0 : be.startsWith(q) ? 1 : be.includes(q) ? 2 : 3;
        if (aExact !== bExact) return aExact - bExact;
      }
      return String(a.employee_number || '').localeCompare(String(b.employee_number || ''), undefined, { numeric: true });
    });
  }, [owners, query, selected]);

  function pick(owner) {
    if (disabledIds?.has(Number(owner.id))) return;
    onChange(String(owner.id));
    setQuery(formatOwner(owner));
    setOpen(false);
  }

  function handleKeyDown(event) {
    if (!open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      setOpen(true);
      return;
    }
    if (!open) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setHighlight(prev => Math.min(prev + 1, Math.max(0, matches.length - 1)));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setHighlight(prev => Math.max(prev - 1, 0));
    } else if (event.key === 'Enter' && matches.length > 0) {
      event.preventDefault();
      const target = matches[Math.min(highlight, matches.length - 1)];
      if (target && !disabledIds?.has(Number(target.id))) pick(target);
    } else if (event.key === 'Escape') {
      setOpen(false);
      if (selected) setQuery(formatOwner(selected));
    }
  }

  return (
    <div className="owner-combobox" ref={containerRef}>
      <div className="owner-combobox-input">
        <input
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          autoComplete="off"
          disabled={disabled}
          value={query}
          placeholder={placeholder}
          onFocus={() => { setOpen(true); setHighlight(0); }}
          onKeyDown={handleKeyDown}
          onChange={event => {
            const next = event.target.value;
            setQuery(next);
            setOpen(true);
            setHighlight(0);
            const trimmed = next.trim().toLowerCase();
            if (!trimmed) {
              onChange('');
              return;
            }
            const exact = owners.find(o => o.employee_number && String(o.employee_number).toLowerCase() === trimmed && !disabledIds?.has(Number(o.id)));
            if (exact) {
              onChange(String(exact.id));
            } else if (value) {
              onChange('');
            }
          }}
        />
        {!disabled && (query || value) && (
          <button
            type="button"
            className="owner-combobox-clear"
            aria-label="Clear selected person"
            onClick={() => { setQuery(''); onChange(''); setOpen(true); }}
          >
            <X size={14} />
          </button>
        )}
      </div>
      {open && !disabled && (
        <div className="owner-combobox-list" role="listbox">
          {!matches.length ? (
            <div className="owner-combobox-empty">No matching person for “{query.trim()}”</div>
          ) : (
            matches.slice(0, 60).map((o, idx) => {
              const isTaken = Boolean(disabledIds?.has(Number(o.id)));
              const isSelected = String(o.id) === String(value);
              return (
                <button
                  key={o.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  disabled={isTaken}
                  className={`owner-combobox-item ${idx === highlight ? 'is-active' : ''} ${isSelected ? 'is-selected' : ''}`}
                  onMouseDown={e => e.preventDefault()}
                  onMouseEnter={() => setHighlight(idx)}
                  onClick={() => pick(o)}
                >
                  <Avatar name={o.name} src={o.avatar_url} small />
                  <div className="owner-combobox-item-meta">
                    <strong>
                      {o.employee_number && <span className="owner-combobox-epf">{o.employee_number}</span>}
                      {o.name}
                    </strong>
                    {o.designation && <small>{o.designation}</small>}
                  </div>
                  {isTaken && <span className="owner-combobox-taken">{disabledLabel}</span>}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

function ClonePlanForm({ plan, owners = [], existingPlans = [], onClose, onCloned }) {
  const [mode, setMode] = useState('person');
  const [ownerId, setOwnerId] = useState('');
  const [year, setYear] = useState(Number(plan.year));
  const [title, setTitle] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const takenOwnerIds = useMemo(
    () => new Set(existingPlans.filter(p => Number(p.year) === Number(year)).map(p => Number(p.owner_id))),
    [existingPlans, year]
  );

  const candidateOwners = useMemo(
    () => owners.filter(o => String(o.id) !== String(plan.owner_id)),
    [owners, plan.owner_id]
  );

  function applySuggestion(nextMode, nextOwnerId, nextYear) {
    if (nextMode === 'year') {
      const yr = Number(nextYear);
      const t = String(plan.title || '').includes(String(plan.year))
        ? String(plan.title).replaceAll(String(plan.year), String(yr))
        : `${plan.title} (${yr})`;
      const c = String(plan.code || '').includes(String(plan.year))
        ? String(plan.code).replaceAll(String(plan.year), String(yr))
        : `${plan.code}-${yr}`;
      setTitle(t.slice(0, 180));
      setCode(c.toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 64));
      return;
    }
    const target = owners.find(o => String(o.id) === String(nextOwnerId));
    if (!target) {
      setTitle('');
      setCode('');
      return;
    }
    const epfClean = String(target.employee_number || target.id).toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    setTitle(`${nextYear} KPI plan — ${target.name}`.slice(0, 180));
    setCode(`PLAN-${nextYear}-${epfClean}`.slice(0, 64));
  }

  function switchMode(nextMode) {
    setMode(nextMode);
    setError(null);
    if (nextMode === 'year') {
      const nextYr = Number(plan.year) + 1;
      setYear(nextYr);
      setOwnerId(String(plan.owner_id));
      applySuggestion('year', plan.owner_id, nextYr);
    } else {
      const sameYr = Number(plan.year);
      setYear(sameYr);
      setOwnerId('');
      applySuggestion('person', '', sameYr);
    }
  }

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = {
        year: Number(year),
        title,
        code,
        ...(mode === 'person' ? { owner_id: Number(ownerId) } : {}),
      };
      const result = await request(`/planning/plans/${plan.id}/clone`, {
        method: 'POST',
        body,
      });
      await onCloned(result.id, result.message || `Plan cloned to ${year}.`);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return <form onSubmit={submit}>
    <div className="modal-body person-modal-body">
      <ErrorBox error={error} />

      <div className="person-form-section plan-modal-section-owner">
        <div className="person-form-section-head">
          <span className="person-form-step">01</span>
          <div>
            <h3>Clone destination</h3>
            <p>Copies all KPAs, KPIs, evaluation sources, activities, SLA modes and sub-activities into an independent draft.</p>
          </div>
        </div>

        <div className="clone-mode-grid">
          <button type="button" className={`clone-mode-card ${mode === 'person' ? 'is-active' : ''}`} onClick={() => switchMode('person')}>
            <span className="clone-mode-icon"><Users size={16} /></span>
            <span>
              <strong>Copy to another person</strong>
              <small>Assign a fresh draft to a colleague</small>
            </span>
          </button>
          <button type="button" className={`clone-mode-card ${mode === 'year' ? 'is-active' : ''}`} onClick={() => switchMode('year')}>
            <span className="clone-mode-icon"><CalendarDays size={16} /></span>
            <span>
              <strong>Copy to next year</strong>
              <small>Roll over for the same owner</small>
            </span>
          </button>
        </div>

        {mode === 'person' && (
          <Field label="Target plan owner (EPF or name)" required hint="Type EPF digits (e.g. 16, 1650) or name to filter live.">
            <OwnerCombobox
              owners={candidateOwners}
              value={ownerId}
              disabled={busy}
              disabledIds={takenOwnerIds}
              disabledLabel={`Has ${year} plan`}
              onChange={nextId => {
                setOwnerId(nextId);
                applySuggestion('person', nextId, year);
              }}
            />
          </Field>
        )}
      </div>

      <div className="person-form-section plan-modal-section-details">
        <div className="person-form-section-head">
          <span className="person-form-step">02</span>
          <div>
            <h3>New draft identity</h3>
            <p>Review the target year, permanent Plan ID and title before creating the draft.</p>
          </div>
        </div>

        <div className="form-grid">
          <Field label="Target year" required>
            <input type="number" min="2000" max="2100" required value={year} onChange={e => {
              const val = Number(e.target.value);
              setYear(e.target.value);
              if (val >= 2000 && val <= 2100) {
                applySuggestion(mode, mode === 'person' ? ownerId : plan.owner_id, val);
              }
            }} />
          </Field>
          <Field label="New Plan ID" required>
            <input required maxLength={64} value={code} onChange={e => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''))} placeholder="e.g. PLAN-2026-17614" />
          </Field>
        </div>
        <Field label="New plan title" required>
          <input required maxLength={180} value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. 2026 KPI plan — Employee Name" />
        </Field>
        <div className="form-note" style={{ marginBottom: 12 }}><Copy size={17} /><span>{mode === 'person' ? 'Creates an independent draft for the selected person. The original plan and its progress are untouched.' : `Activity due dates will automatically shift to ${year}. Existing assignments and progress from ${plan.year} are not copied.`}</span></div>
      </div>
    </div>
    <div className="modal-footer">
      <button className="btn btn-secondary" type="button" disabled={busy} onClick={onClose}>Cancel</button>
      <button className="btn btn-primary" disabled={busy || (mode === 'person' && !ownerId)}>{busy ? <LoaderCircle size={16} className="spin" /> : <Copy size={16} />}{mode === 'person' ? 'Clone as draft' : `Clone as ${year} draft`}</button>
    </div>
  </form>;
}

function RemovePlanDialog({ plan, onClose, onRemoved }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(true);
  const removing = useRef(false);

  async function load() {
    setLoading(true);
    setError(null);
    setPreview(null);
    try {
      setPreview(await request('/planning/plans/' + plan.id + '/deletion'));
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { load(); }, []);

  async function remove() {
    if (removing.current || !preview) return;
    removing.current = true;
    setBusy(true);
    setError(null);
    try {
      await request('/planning/plans/' + plan.id, {
        method: 'DELETE', body: { revision: preview.revision, deletion_token: preview.deletion_token },
      });
      onRemoved();
    } catch (err) {
      setError(err);
      setPreview(null);
    } finally {
      removing.current = false;
      setBusy(false);
    }
  }

  const labels = { items: 'KPAs, KPIs and activities', revisions: 'Saved plan revisions', assignments: 'Activity assignments',
    tasks: 'Tasks and subtasks', submissions: 'Task submissions', kpi_assignments: 'KPI assignments', monthly_results: 'Monthly results' };
  return <Modal title="Delete this plan?" subtitle={preview?.plan.code || plan.code} onClose={() => { if (!removing.current) onClose(); }}>
    <div className="modal-body">
      <ErrorBox error={error} />
      {loading ? <p><LoaderCircle className="spin" size={18} /> Loading linked records…</p> : preview ? <>
        <p className="confirm-copy">This permanently deletes <strong>{preview.plan.title}</strong> and all linked work listed below.</p>
        <ul>{Object.entries(preview.counts).filter(([, count]) => count > 0).map(([key, count]) => <li key={key}>{labels[key]} · <strong>{count}</strong></li>)}</ul>
        <p className="confirm-copy">The plan’s contribution is removed from live dashboards and personal performance calculations. This action cannot be undone.</p>
      </> : <button className="btn btn-secondary" onClick={load}>Reload deletion details</button>}
    </div>
    <div className="modal-footer">
      <button className="btn btn-secondary" disabled={busy} onClick={onClose}>Cancel</button>
      <button className="btn btn-primary" disabled={busy || loading || !preview} onClick={remove}>{busy ? <LoaderCircle className="spin" size={16} /> : <Trash2 size={16} />}Delete plan</button>
    </div>
  </Modal>;
}

function CreatePlanForm({ data, onClose, onCreated }) {
  const currentYear = new Date().getFullYear();
  const [departmentId, setDepartmentId] = useState(() => (data.departments.length === 1 ? String(data.departments[0].id) : ''));
  const [copyFromPlanId, setCopyFromPlanId] = useState('');
  const [form, setForm] = useState({ title: '', code: null, owner_id: '', year: currentYear, kpas: [] });
  const [error, setError] = useState(null), [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault(); setBusy(true); setError(null);
    try {
      const result = copyFromPlanId
        ? await request(`/planning/plans/${copyFromPlanId}/clone`, {
          method: 'POST',
          body: { owner_id: Number(form.owner_id), year: Number(form.year), code, title: form.title },
        })
        : await request('/planning/plans', {
          method: 'POST',
          body: { ...form, code, owner_id: Number(form.owner_id), year: Number(form.year) },
        });
      await onCreated(result.id);
    } catch (err) { setError(err); }
    finally { setBusy(false); }
  }
  const selectedOwner = ownerOf(data, form.owner_id);
  const owners = data.owners.filter(owner => data.memberships.some(membership =>
    sameId(membership.user_id, owner.id) && sameId(membership.department_id, departmentId)));
  const takenOwnerIds = useMemo(
    () => new Set((data.plans || []).filter(p => Number(p.year) === Number(form.year)).map(p => Number(p.owner_id))),
    [data.plans, form.year]
  );
  const copyablePlans = useMemo(
    () => (data.plans || [])
      .filter(p => p.can_edit !== false && Number(p.kpa_count || 0) > 0)
      .map(p => {
        const owner = ownerOf(data, p.owner_id);
        return {
          ...p,
          owner_name: owner?.name || 'Unknown',
          owner_epf: owner?.employee_number || '',
        };
      })
      .sort((a, b) => String(a.owner_epf || a.owner_name).localeCompare(String(b.owner_epf || b.owner_name), undefined, { numeric: true })),
    [data]
  );
  const selectedDept = data.departments.find(d => sameId(d.id, departmentId));
  const selectedTemplate = copyablePlans.find(p => sameId(p.id, copyFromPlanId));
  const departments = departmentsForOwner(data, form.owner_id);
  const code = form.code ?? (selectedOwner && form.year ? `PLAN-${form.year}-${selectedOwner.employee_number || selectedOwner.id}`.toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 64) : '');
  return <form onSubmit={submit}>
    <div className="modal-body person-modal-body">
      <ErrorBox error={error} />

      <div className="plan-preview-card" aria-label="Plan preview">
        <div className="plan-preview-avatar">
          {selectedOwner ? (
            <Avatar name={selectedOwner.name} src={selectedOwner.avatar_url} />
          ) : (
            <span className="plan-preview-placeholder-icon"><FolderTree size={20} /></span>
          )}
        </div>
        <div className="plan-preview-copy">
          <div className="plan-preview-title-row">
            <strong>{form.title.trim() || (selectedOwner ? `${form.year} KPI plan — ${selectedOwner.name}` : 'New personal performance plan')}</strong>
            {code && <span className="plan-preview-code">{code}</span>}
          </div>
          <div className="plan-preview-sub">
            {selectedOwner ? (
              <span>{selectedOwner.name}{selectedOwner.employee_number ? ` · EPF ${selectedOwner.employee_number}` : ''}{selectedOwner.designation ? ` · ${selectedOwner.designation}` : ''}</span>
            ) : (
              <span>Select a department and plan owner below to initialize the draft.</span>
            )}
          </div>
          <div className="plan-preview-sub" style={{ marginTop: 6 }}>
            {selectedDept && <span className="plan-preview-chip"><Building2 size={11} /> {selectedDept.name}</span>}
            {form.year && <span className="plan-preview-chip"><CalendarDays size={11} /> {form.year}</span>}
            {departments.filter(d => !sameId(d.id, departmentId)).map(d => (
              <span className="plan-preview-chip" key={d.id}><Building2 size={11} /> {d.name}</span>
            ))}
            {selectedTemplate && (
              <span className="plan-preview-chip is-copy"><Copy size={11} /> Copying {selectedTemplate.kpa_count} KPAs from {selectedTemplate.owner_name}</span>
            )}
          </div>
        </div>
      </div>

      <div className="person-form-section plan-modal-section-owner">
        <div className="person-form-section-head">
          <span className="person-form-step">01</span>
          <div>
            <h3>Owner &amp; performance year</h3>
            <p>Pick the department, target year, and employee who owns this personal plan.</p>
          </div>
        </div>

        <div className="form-grid">
          <Field label="Department" required>
            <select value={departmentId} required disabled={busy} onChange={event => {
              setDepartmentId(event.target.value);
              setForm(previous => ({ ...previous, owner_id: '' }));
              setError(null);
            }}>
              <option value="">Select department</option>
              {data.departments.map(department => <option key={department.id} value={department.id}>{department.name}</option>)}
            </select>
          </Field>
          <Field label="Performance year" required>
            <input type="number" min="2000" max="2100" value={form.year}
              onChange={event => setForm({ ...form, year: event.target.value })} required />
          </Field>
        </div>

        <Field label="Plan owner (EPF or name)" required hint={departmentId ? 'Type EPF number (e.g. 11434) or name to filter and pick.' : 'Choose a department first.'}>
          <OwnerCombobox
            owners={owners}
            value={form.owner_id}
            disabled={busy || !departmentId || !owners.length}
            disabledIds={takenOwnerIds}
            disabledLabel={`Has ${form.year} plan`}
            placeholder={departmentId ? 'Type EPF number or name…' : 'Select department first'}
            onChange={nextOwnerId => {
              const picked = owners.find(o => sameId(o.id, nextOwnerId));
              setForm(previous => ({
                ...previous,
                owner_id: nextOwnerId,
                title: !previous.title.trim() && picked ? `${previous.year} KPI plan — ${picked.name}`.slice(0, 180) : previous.title,
              }));
            }}
          />
        </Field>
      </div>

      <div className="person-form-section plan-modal-section-details">
        <div className="person-form-section-head">
          <span className="person-form-step">02</span>
          <div>
            <h3>Plan identity &amp; starting structure</h3>
            <p>Set the plan title and permanent Plan ID, or optionally copy responsibilities from an existing plan.</p>
          </div>
        </div>

        <div className="form-grid">
          <Field label="Plan title" required>
            <input value={form.title} onChange={event => setForm({ ...form, title: event.target.value })}
              maxLength={180} placeholder="e.g. 2026 IT and digital services plan" required />
          </Field>
          <Field label="Plan ID" required hint="Letters, numbers, hyphens and underscores.">
            <input value={code} onChange={event => setForm({ ...form, code: event.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '') })}
              maxLength={64} placeholder="PLAN-2026-EMP001" required />
          </Field>
        </div>

        {copyablePlans.length > 0 && (
          <Field
            label="Copy from another person’s plan (optional)"
            hint="Leave blank to start empty, or pick an existing plan to copy all its KPAs, KPIs, activities and weights into this draft."
          >
            <select value={copyFromPlanId} disabled={busy} onChange={event => setCopyFromPlanId(event.target.value)}>
              <option value="">Start blank (empty plan)</option>
              {copyablePlans.map(p => (
                <option key={p.id} value={p.id}>
                  {p.owner_epf ? `EPF ${p.owner_epf} · ` : ''}{p.owner_name} — {p.title} ({p.year} · {p.kpa_count} KPAs · {p.activity_count} activities)
                </option>
              ))}
            </select>
          </Field>
        )}

        <div className="form-note" style={{ marginBottom: 12 }}><Target size={18} /><span>{copyFromPlanId ? 'All KPAs, KPIs, activities, SLA modes and evaluation sources from the selected plan will be copied into a new draft you can edit before publishing.' : 'The selected person has one plan per year, with KPA weights adding up to 100%. You can save incomplete allocations as a draft.'}</span></div>
      </div>
    </div>
    <div className="modal-footer">
      <button className="btn btn-secondary" type="button" onClick={onClose} disabled={busy}>Cancel</button>
      <button className="btn btn-primary" disabled={busy || !departmentId || !owners.some(owner => sameId(owner.id, form.owner_id))}>
        {busy ? <LoaderCircle size={17} className="spin" /> : copyFromPlanId ? <Copy size={17} /> : <Plus size={17} />}
        {copyFromPlanId ? 'Copy & create draft' : 'Create draft'}
      </button>
    </div>
  </form>;
}

const IS_BSC_CATEGORIES = ['Finance', 'Customer', 'Internal Processes', 'Learning & Growth'];
function isInformationSystemsDept(dept) {
  if (!dept) return false;
  const code = String(dept.code || '').trim().toUpperCase();
  const name = String(dept.name || '').trim().toLowerCase();
  return code === 'IS' || name === 'information systems' || name.includes('information systems');
}

function PlanEditor({ detail, data, onDirty, onBack, onSaved, onHistory, onClone, onScorecard }) {
  const [draft, setDraft] = useState(() => clone(detail.plan));
  const [expanded, setExpanded] = useState(new Set());
  const [kpaQuery, setKpaQuery] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState(null);
  const [confirmPublish, setConfirmPublish] = useState(false), [remove, setRemove] = useState(null);
  const ownerIsNonHof = data.memberships.some(m => sameId(m.user_id, draft.owner_id) && m.responsibility !== 'hof');
  const [autoActivate, setAutoActivate] = useState(ownerIsNonHof);
  const dirty = JSON.stringify(draft) !== JSON.stringify(detail.plan);
  const editor = detail.can_edit;
  const owner = ownerOf(data, draft.owner_id);
  const availableDepartments = departmentsForOwner(data, draft.owner_id);
  const defaultDepartmentId = availableDepartments[0]?.id ?? '';
  const issues = detail.issues || [];
  const total = sumWeights(draft.kpas);
  const allocComplete = Math.abs(total - 1) < 0.00005 && draft.kpas.length > 0;
  const allocPct = Math.min(Math.max(total, 0), 1) * 100;
  const kpiCount = draft.kpas.reduce((sum, kpa) => sum + kpa.kpis.length, 0);
  const activityCount = draft.kpas.reduce((sum, kpa) => sum + kpa.kpis.reduce((sub, kpi) => sub + kpi.activities.length, 0), 0);
  const allKpasExpanded = draft.kpas.length > 0 && draft.kpas.every(kpa => expanded.has(kpa.code));
  const indexedKpas = useMemo(() => {
    const term = kpaQuery.trim().toLowerCase();
    return draft.kpas
      .map((kpa, index) => ({ kpa, index }))
      .filter(({ kpa }) => {
        if (!term) return true;
        if ([kpa.code, kpa.title, kpa.category, departmentOf(data, kpa.department_id)?.name].some(v => String(v || '').toLowerCase().includes(term))) return true;
        return kpa.kpis.some(kpi =>
          [kpi.code, kpi.title].some(v => String(v || '').toLowerCase().includes(term)) ||
          kpi.activities.some(act => [act.code, act.title].some(v => String(v || '').toLowerCase().includes(term)))
        );
      });
  }, [draft.kpas, kpaQuery, data]);
  useEffect(() => { onDirty(dirty); }, [dirty, onDirty]);
  function change(action) { setDraft(previous => { const next = clone(previous); action(next); return next; }); }
  function toggleAllKpas() {
    if (allKpasExpanded) {
      setExpanded(new Set());
    } else {
      setExpanded(new Set(draft.kpas.map(kpa => kpa.code)));
    }
  }
  function addKpa() { const code = newId('KPA'); setExpanded(previous => new Set(previous).add(code)); change(next => next.kpas.push({ code, title: '', department_id: defaultDepartmentId, category: '', weight: null, notes: '', kpis: [] })); }
  function toggleLevel(event, code) {
    if (event.target !== event.currentTarget) return;
    const open = event.currentTarget.open;
    setExpanded(previous => {
      if (previous.has(code) === open) return previous;
      const next = new Set(previous);
      if (open) next.add(code); else next.delete(code);
      return next;
    });
  }
  function addKpi(i) {
    const code = newId('KPI');
    setExpanded(previous => new Set(previous).add(draft.kpas[i].code).add(code));
    change(next => next.kpas[i].kpis.push({ code, title: '', weight: null, target_value: null, target_unit: '', frequency: '', direction: 'higher', source_document: '', notes: '', activities: [] }));
  }
  function addActivity(i, j) {
    const code = newId('ACT');
    setExpanded(previous => new Set(previous).add(draft.kpas[i].code).add(draft.kpas[i].kpis[j].code).add(code));
    change(next => next.kpas[i].kpis[j].activities.push({ code, title: '', weight: null, execution_mode: 'delivery', sla_hours: null, due_date: '', notes: '', sub_activities: [] }));
  }
  function revealInvalid(event) {
    const codes = [];
    let level = event.target.closest('details[data-plan-level]');
    while (level) {
      level.open = true;
      codes.push(level.dataset.planLevel);
      level = level.parentElement.closest('details[data-plan-level]');
    }
    if (codes.length) setExpanded(previous => new Set([...previous, ...codes]));
  }
  async function save(e) {
    e.preventDefault(); setBusy(true); setError(null);
    const payload = {
      ...draft,
      kpas: draft.kpas.map(kpa => ({
        ...kpa,
        department_id: kpa.department_id || defaultDepartmentId,
        kpis: kpa.kpis.map(kpi => ({ ...kpi, direction: kpi.direction || 'higher' })),
      })),
    };
    try { await request(`/planning/plans/${draft.id}`, { method: 'PUT', body: payload }); await onSaved(draft.id, 'Draft saved. Your revision history is up to date.'); }
    catch (err) { setError(err); }
    finally { setBusy(false); }
  }
  async function publish() {
    setBusy(true); setError(null);
    try {
      const res = await request(`/planning/plans/${draft.id}/publish`, { method: 'POST', body: { revision: draft.revision, auto_activate: autoActivate } });
      setConfirmPublish(false);
      const suffix = res?.auto_activated_count > 0 ? ` ${res.auto_activated_count} personal activities auto-started for supervisor review.` : '';
      await onSaved(draft.id, `Plan published. The plan owner can now view this version.${suffix}`);
    }
    catch (err) { setConfirmPublish(false); setError(err); }
    finally { setBusy(false); }
  }
  const statusLabel = draft.status === 'published' ? 'Published' : draft.excel_source ? 'Excel draft' : 'Draft';
  return <div className="plan-detail-shell">
    <section className="pdet-hero" aria-label="Performance plan summary">
      <div className="pdet-hero-top">
        <button className="pdet-back-btn" type="button" onClick={onBack}>
          <ArrowLeft size={15} /> All performance plans
        </button>
        <div className="pdet-hero-actions">
          <span className={`pdet-status-chip ${draft.status === 'published' ? 'is-published' : 'is-draft'}`}>
            <span className="pdet-status-dot" />
            {statusLabel}
          </span>
          {onScorecard && (
            <button className="pdet-hero-btn" type="button" onClick={onScorecard}>
              <FileDown size={14} /> Scorecard PDF
            </button>
          )}
          {editor && onClone && (
            <button className="pdet-hero-btn" type="button" onClick={onClone}>
              <Copy size={14} /> Clone plan
            </button>
          )}
          <button className="pdet-hero-btn" type="button" onClick={onHistory}>
            <History size={14} /> Revision history
          </button>
        </div>
      </div>

      <div className="pdet-hero-body">
        <div className="pdet-eyebrow-row">
          <span className="pdet-code-pill">{draft.code}</span>
          <span className="pdet-ver-pill">Version {draft.revision}</span>
          <span className="pdet-type-label">
            {detail.department_view_only ? 'Department plan view' : editor ? 'Personal performance plan' : 'Published personal plan'}
          </span>
        </div>
        <h1 className="pdet-hero-title">{draft.title}</h1>
        <div className="pdet-owner-row">
          <span className="pdet-owner-pill">
            <Avatar name={owner?.name} src={owner?.avatar_url} small />
            <strong>{owner?.name || 'Owner unavailable'}</strong>
            {owner?.employee_number && <small>· EPF {owner.employee_number}</small>}
          </span>
          <span className="pdet-meta-chip">
            <CalendarDays size={13} /> {draft.year}
          </span>
          {availableDepartments.map(dept => (
            <span className="pdet-meta-chip" key={dept.id}>
              <Building2 size={13} /> {dept.name}
            </span>
          ))}
          {draft.excel_source && (
            <span className="pdet-meta-chip is-excel" title={`Imported from ${draft.excel_source.filename} (${draft.excel_source.sheet})`}>
              <FileSpreadsheet size={13} /> {draft.excel_source.filename} · {draft.excel_source.sheet}
            </span>
          )}
        </div>
      </div>

      <div className="pdet-metrics">
        <div className="pdet-metric">
          <span className="pdet-metric-label">KPAs</span>
          <strong className="pdet-metric-value">{draft.kpas.length}</strong>
        </div>
        <div className="pdet-metric">
          <span className="pdet-metric-label">KPIs</span>
          <strong className="pdet-metric-value">{kpiCount}</strong>
        </div>
        <div className="pdet-metric">
          <span className="pdet-metric-label">Activities</span>
          <strong className="pdet-metric-value">{activityCount}</strong>
        </div>
        <div className="pdet-metric pdet-metric-alloc">
          <div className="pdet-metric-alloc-head">
            <span className="pdet-metric-label">{detail.department_view_only ? 'Department share' : 'Personal plan allocation'}</span>
            <strong className={`pdet-metric-alloc-val ${allocComplete ? 'is-complete' : ''}`}>
              {!draft.kpas.length ? 'Not set' : percent(total)}
              {allocComplete && <CheckCircle2 size={15} />}
            </strong>
          </div>
          <div className={`pdet-metric-bar ${allocComplete ? 'is-complete' : ''}`}>
            <span style={{ width: `${allocPct}%` }} />
          </div>
        </div>
        <div className="pdet-metric">
          <span className="pdet-metric-label">{editor ? 'Last published' : 'Published on'}</span>
          <strong className="pdet-metric-value is-date">{dateLabel(draft.published_at)}</strong>
        </div>
      </div>
    </section>

    <ErrorBox error={error} />
    {detail.department_view_only && <div className="pdet-notice is-warn"><ShieldCheck size={18} /><span>Department view only. Other departments and full-plan history are hidden. Editing, publishing and deletion require access to the complete plan.</span></div>}
    {!editor ? <PublishedPlan plan={draft} data={data} /> : <>
      {detail.published_revision && draft.status === 'draft' && <div className="pdet-notice"><FileCheck2 size={18} /><span>A published version is available to the plan owner. These draft edits stay private until you publish a new version.</span></div>}
      <form id="performance-plan-form" onSubmit={save} onInvalidCapture={revealInvalid}>
        <fieldset className="plan-fieldset" disabled={busy}>
          <section className="pdet-title-card">
            <Field label="Plan title" required>
              <input value={draft.title} onChange={e => change(next => { next.title = e.target.value; })} maxLength={180} required />
            </Field>
            <div className="pdet-title-meta">
              <span className="pdet-title-tag"><Users size={13} />{owner?.name || 'Owner'}</span>
              <span className="pdet-title-tag"><FolderTree size={13} />{draft.code}</span>
              <span className="pdet-title-tag"><CalendarDays size={13} />{draft.year}</span>
            </div>
          </section>

          <div className="pdet-section-bar">
            <div className="pdet-section-left">
              <div className="pdet-section-heading-row">
                <h2>Key performance areas</h2>
                <span className={`pdet-alloc-badge ${allocComplete ? 'is-ok' : ''}`}>
                  {allocComplete ? '100% allocated' : `${percent(total)} allocated`}
                </span>
              </div>
              <p>Allocate one 100% total across every department in this personal plan.</p>
            </div>
            <div className="pdet-section-actions">
              {draft.kpas.length > 0 && (
                <>
                  <label className="pdet-inline-search">
                    <Search size={14} />
                    <input
                      aria-label="Filter KPAs, KPIs or activities"
                      placeholder="Filter KPAs, KPIs…"
                      value={kpaQuery}
                      onChange={e => setKpaQuery(e.target.value)}
                    />
                    {kpaQuery && (
                      <button type="button" className="icon-button" aria-label="Clear filter" onClick={() => setKpaQuery('')} style={{ padding: 2 }}>
                        <X size={13} />
                      </button>
                    )}
                  </label>
                  <button type="button" className="pdet-toggle-all-btn" onClick={toggleAllKpas}>
                    {allKpasExpanded ? <ChevronsDownUp size={14} /> : <ChevronsUpDown size={14} />}
                    {allKpasExpanded ? 'Collapse all' : 'Expand all'}
                  </button>
                </>
              )}
              <button className="pdet-add-kpa-btn" type="button" onClick={addKpa} disabled={draft.kpas.length >= 50}>
                <Plus size={15} /> Add KPA
              </button>
            </div>
          </div>

          {!draft.kpas.length && <section className="panel"><Empty icon={Target} title="Add the first area of responsibility" text="Start with a KPA, then add the KPIs and activities that support it." action={<button className="btn btn-primary" type="button" onClick={addKpa}><Plus size={16} />Add first KPA</button>} /></section>}
          {draft.kpas.length > 0 && !indexedKpas.length && (
            <section className="panel"><Empty icon={Search} title="No matching KPAs or KPIs" text={`No responsibilities match "${kpaQuery}".`} action={<button className="btn btn-secondary" type="button" onClick={() => setKpaQuery('')}>Clear filter</button>} /></section>
          )}
          {indexedKpas.map(({ kpa, index: i }) => {
            const deptObj = departmentOf(data, kpa.department_id || defaultDepartmentId);
            const useIsBscSelect = isInformationSystemsDept(deptObj);
            const bscOptions = useIsBscSelect && kpa.category && !IS_BSC_CATEGORIES.includes(kpa.category)
              ? [...IS_BSC_CATEGORIES, kpa.category]
              : IS_BSC_CATEGORIES;
            const kpaActCount = kpa.kpis.reduce((s, k) => s + k.activities.length, 0);
            return <details className="kpa-editor" key={kpa.code} data-plan-level={kpa.code} open={expanded.has(kpa.code)} onToggle={event => toggleLevel(event, kpa.code)}><summary><span className="kpa-number">{String(i + 1).padStart(2, '0')}</span><span><small>{kpa.code}</small><strong>{kpa.title || 'New key performance area'}</strong>{kpa.category && <div className="pdet-kpa-meta-line"><span className="pdet-kpa-subchip">{kpa.category}</span></div>}</span><div className="item-summary-right">{recent(kpa.changed_at) && <span className="recent-label">Recent change</span>}<span className="pdet-kpa-count-pill">{kpa.kpis.length} KPI{kpa.kpis.length === 1 ? '' : 's'} · {kpaActCount} act.</span><span className="weight-pill">{percent(kpa.weight)}</span><ChevronRight size={17} /></div></summary><div className="kpa-editor-body"><div className="item-actions"><span>KPA details</span><button className="text-button remove-item" type="button" onClick={() => setRemove({ label: kpa.title || kpa.code, action: () => change(next => next.kpas.splice(i, 1)) })}><Trash2 size={14} />Remove KPA</button></div>
            <Field label="KPA title" required><textarea rows={2} value={kpa.title} onChange={e => change(next => { next.kpas[i].title = e.target.value; })} maxLength={1000} placeholder="Describe the area of responsibility" required /></Field><div className="kpa-fields"><Field label="Balanced scorecard category">{useIsBscSelect ? <select value={kpa.category || ''} onChange={e => change(next => { next.kpas[i].category = e.target.value; })}><option value="">Select Balanced Scorecard</option>{bscOptions.map(option => <option key={option} value={option}>{option}</option>)}</select> : <input value={kpa.category || ''} maxLength={100} placeholder="e.g. Finance" onChange={e => change(next => { next.kpas[i].category = e.target.value; })} />}</Field><WeightField label="Weight in personal plan" value={kpa.weight} onChange={value => change(next => { next.kpas[i].weight = value; })} /></div>
            <div className="nested-section-heading"><div><h3>KPIs in this KPA</h3><span>{percent(sumWeights(kpa.kpis))} allocated</span></div><button type="button" className="btn btn-secondary btn-small" disabled={kpa.kpis.length >= 30} onClick={() => addKpi(i)}><Plus size={14} />Add KPI</button></div>
            {!kpa.kpis.length && <div className="nested-empty">No KPIs yet. Add the measures used to assess this responsibility.</div>}
            {kpa.kpis.map((kpi, j) => {
              const actTotal = sumWeights(kpi.activities);
              const actRem = Math.round((1 - actTotal) * 10000) / 10000;
              const actRemTone = Math.abs(actRem) < 0.00005 ? 'is-complete' : actRem < 0 ? 'is-over' : 'is-left';
              const actRemLabel = Math.abs(actRem) < 0.00005
                ? '100% allocated'
                : actRem > 0
                  ? `${percent(actRem)} remaining`
                  : `${percent(Math.abs(actRem))} over 100%`;
              const actWeightHint = Math.abs(actRem) < 0.00005
                ? '100% allocated'
                : actRem > 0
                  ? `${percent(actRem)} remaining out of 100%`
                  : `${percent(Math.abs(actRem))} over 100%`;
              return <details className="kpi-editor" key={kpi.code} data-plan-level={kpi.code} open={expanded.has(kpi.code)} onToggle={event => toggleLevel(event, kpi.code)}><summary className="plan-level-summary"><span><small>{kpi.code}</small><strong>{kpi.title || 'New KPI'}</strong><small>{kpi.activities.length} activities</small></span><span className="plan-level-metrics"><span className="weight-pill">{percent(kpi.weight)}</span><ChevronRight size={17} /></span></summary><div className="kpi-editor-content"><div className="kpi-editor-heading"><div><Target size={17} /><strong>{kpi.code}</strong>{recent(kpi.changed_at) && <span className="recent-label">Recent change</span>}</div><button type="button" className="icon-button danger" aria-label={`Remove ${kpi.code}`} onClick={() => setRemove({ label: kpi.title || kpi.code, action: () => change(next => next.kpas[i].kpis.splice(j, 1)) })}><Trash2 size={15} /></button></div><NumberedTextList label="KPI title" required singleWithoutNumber firstPlaceholder="e.g. Capital Budget Utilization Rate" itemLabel="KPI measure" addLabel="Add KPI measure" value={kpi.title || ''} onChange={val => change(next => { next.kpas[i].kpis[j].title = val; })} /><div className="kpi-fields kpi-fields-compact"><WeightField label="Weight within KPA" value={kpi.weight} onChange={value => change(next => { next.kpas[i].kpis[j].weight = value; })} /><Field label="Monitoring frequency"><select value={kpi.frequency || ''} onChange={e => change(next => { next.kpas[i].kpis[j].frequency = e.target.value; })}><option value="">Select frequency</option>{['Monthly', 'Quarterly', 'Annually', 'On completion'].map(frequency => <option key={frequency}>{frequency}</option>)}</select></Field></div><NumberedTextList label="Source document for evaluation" firstPlaceholder="e.g. Financial Statements" itemLabel="Source document" addLabel="Add source document" value={kpi.source_document || ''} onChange={val => change(next => { next.kpas[i].kpis[j].source_document = val; })} />
                <div className="activities-heading"><div><h4>Supporting activities</h4><div className="activities-alloc-meta"><small>{percent(actTotal)} allocated within this KPI</small><span className={`act-rem-pill ${actRemTone}`}>{actRemLabel}</span></div></div></div>
                {!kpi.activities.length && <div className="nested-empty activity-empty">No activities added (optional). Add activities below if needed.</div>}
                {kpi.activities.map((activity, k) => <details className="activity-editor" key={activity.code} data-plan-level={activity.code} open={expanded.has(activity.code)} onToggle={event => toggleLevel(event, activity.code)}><summary className="plan-level-summary"><span><small>{activity.code}{(activity.execution_mode || 'delivery') === 'operational' ? ' · Operational / SLA' : ''}</small><strong>{activity.title || 'New activity'}</strong></span><span className="plan-level-metrics"><span className="weight-pill">{percent(activity.weight)}</span><ChevronRight size={17} /></span></summary><div className="activity-editor-content"><div className="activity-editor-label"><span>{activity.code}</span>{recent(activity.changed_at) && <span className="recent-label">Recent change</span>}<button type="button" className="icon-button danger" aria-label={`Remove ${activity.code}`} onClick={() => setRemove({ label: activity.title || activity.code, action: () => change(next => next.kpas[i].kpis[j].activities.splice(k, 1)) })}><Trash2 size={14} /></button></div><Field label="Activity description" required><textarea rows={2} value={activity.title} maxLength={1000} placeholder="Describe the work to be done" required onChange={e => change(next => { next.kpas[i].kpis[j].activities[k].title = e.target.value; })} /></Field><div className="activity-fields"><WeightField label="Weight within KPI" value={activity.weight} hint={actWeightHint} onChange={value => change(next => { next.kpas[i].kpis[j].activities[k].weight = value; })} /><Field label="Execution mode" hint="Operational activities start at 100% and only drop on supervisor deductions."><select value={activity.execution_mode || 'delivery'} onChange={e => change(next => { next.kpas[i].kpis[j].activities[k].execution_mode = e.target.value; if (e.target.value !== 'operational') next.kpas[i].kpis[j].activities[k].sla_hours = null; })}><option value="delivery">Delivery / Project (0% → 100%)</option><option value="operational">Operational / SLA (100% − deductions)</option></select></Field><Field label="Due date (optional)"><input type="date" value={activity.due_date || ''} onChange={e => change(next => { next.kpas[i].kpis[j].activities[k].due_date = e.target.value; })} /></Field></div></div></details>)}
                <div className="activities-footer">
                  <span className={`act-rem-pill ${actRemTone}`}>{actRemLabel}</span>
                  <button type="button" className="btn btn-secondary btn-small" disabled={kpi.activities.length >= 50} onClick={() => addActivity(i, j)}><Plus size={14} />Add activity</button>
                </div>
              </div></details>;
            })}
          </div></details>;
          })}
        </fieldset>
      </form>
      <section className={`publication-check panel ${!issues.length && !dirty ? 'publication-ready' : ''}`}><div><ShieldCheck size={20} /><div><h3>{dirty ? 'Save to check publication readiness' : issues.length ? `${issues.length} item${issues.length === 1 ? '' : 's'} to resolve before publishing` : 'Ready to publish'}</h3><p>{dirty ? 'Your current edits have not been saved or validated for publication.' : issues.length ? 'Drafts can stay incomplete. Resolve these details before publishing.' : 'The saved allocation and required KPI fields are complete.'}</p></div></div>{!dirty && issues.length > 0 && <ul>{issues.map((issue, i) => <li key={i}>{issue}</li>)}</ul>}</section>
      <div className="plan-save-bar">
        <div className="pdet-save-status">
          <span className={dirty ? 'unsaved-dot' : 'saved-dot'} />
          <span>{dirty ? 'Unsaved changes' : `Saved version ${draft.revision}`}</span>
          <small>{draft.status === 'published' ? 'Published' : 'Draft'}</small>
        </div>
        <div className="pdet-save-actions">
          <button type="submit" form="performance-plan-form" className="btn btn-secondary" disabled={busy || !dirty}>{busy ? <LoaderCircle className="spin" size={16} /> : <Save size={16} />}Save draft</button>
          <button className="btn btn-primary" disabled={busy || dirty || issues.length > 0 || draft.status === 'published'} onClick={() => setConfirmPublish(true)}><Send size={16} />Publish plan</button>
        </div>
      </div>
    </>}
    {confirmPublish && <Modal title="Publish this performance plan?" subtitle={`${draft.code} · version ${draft.revision}`} onClose={() => { if (!busy) setConfirmPublish(false); }}><div className="modal-body"><p className="confirm-copy">This publishes the saved plan for <strong>{owner?.name}</strong>. The plan owner will see this version. Future edits will start a new draft while this published version stays available.</p>{ownerIsNonHof && <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 12, fontSize: 13, cursor: 'pointer' }}><input type="checkbox" checked={autoActivate} onChange={e => setAutoActivate(e.target.checked)} /><span>Auto-start personal activities with immediate supervisor as reviewer (when a single reporting manager exists)</span></label>}</div><div className="modal-footer"><button className="btn btn-secondary" disabled={busy} onClick={() => setConfirmPublish(false)}>Cancel</button><button className="btn btn-primary" disabled={busy} onClick={publish}>{busy ? <LoaderCircle className="spin" size={16} /> : <Send size={16} />}Publish now</button></div></Modal>}
    {remove && <Modal title="Remove this responsibility?" subtitle="The removal is recorded when you save the draft." onClose={() => setRemove(null)}><div className="modal-body"><p className="confirm-copy"><strong>{remove.label}</strong> and its child items will be removed from the current draft. Previously saved revisions remain in the history.</p></div><div className="modal-footer"><button className="btn btn-secondary" onClick={() => setRemove(null)}>Keep item</button><button className="btn btn-primary" onClick={() => { remove.action(); setRemove(null); }}>Remove from draft</button></div></Modal>}
  </div>;
}

function WeightField({ label, value, onChange, hint }) {
  return <Field label={label} hint={hint}><div className="percentage-input"><input type="number" min="0" max="100" step="0.01" value={value === null || value === undefined ? '' : Number((value * 100).toFixed(2))} placeholder="0" onChange={e => onChange(e.target.value === '' ? null : Math.round(Number(e.target.value) * 100) / 10000)} /><span>%</span></div></Field>;
}

function parseNumberedLines(raw) {
  if (!raw || !String(raw).trim()) return [''];
  const lines = String(raw)
    .split(/\r?\n/)
    .map(line => line.replace(/^\s*\d+[.)]\s*/, '').trim())
    .filter(Boolean);
  return lines.length ? lines : [''];
}

function serializeNumberedLines(items, singleWithoutNumber = false) {
  const nonEmpty = items.map(item => item.trim()).filter(Boolean);
  if (!nonEmpty.length) return '';
  if (nonEmpty.length === 1 && singleWithoutNumber) {
    return nonEmpty[0].slice(0, 1000);
  }
  return nonEmpty.map((item, idx) => `${idx + 1}. ${item}`).join('\n').slice(0, 1000);
}

function NumberedTextList({
  label,
  value,
  onChange,
  required = false,
  singleWithoutNumber = false,
  firstPlaceholder = '',
  itemLabel = 'Item',
  addLabel = 'Add item',
}) {
  const [items, setItems] = useState(() => parseNumberedLines(value));
  const inputRefs = useRef([]);
  const lastSerializedRef = useRef(serializeNumberedLines(parseNumberedLines(value), singleWithoutNumber));

  useEffect(() => {
    const normalized = String(value || '').trim();
    if (normalized !== lastSerializedRef.current) {
      const parsed = parseNumberedLines(value);
      lastSerializedRef.current = serializeNumberedLines(parsed, singleWithoutNumber);
      setItems(parsed);
    }
  }, [value, singleWithoutNumber]);

  function commit(next) {
    setItems(next);
    const serialized = serializeNumberedLines(next, singleWithoutNumber);
    lastSerializedRef.current = serialized;
    onChange(serialized);
  }

  function addItem() {
    const next = [...items, ''];
    setItems(next);
    requestAnimationFrame(() => {
      inputRefs.current[next.length - 1]?.focus();
    });
  }

  function updateItem(idx, text) {
    const next = items.map((val, i) => (i === idx ? text : val));
    commit(next);
  }

  function removeItem(idx) {
    const next = items.filter((_, i) => i !== idx);
    commit(next.length ? next : ['']);
  }

  function handleKeyDown(e, idx) {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (idx === items.length - 1) {
        addItem();
      } else {
        inputRefs.current[idx + 1]?.focus();
      }
    }
  }

  return (
    <div className="kpi-source-docs-field">
      <Field label={label} required={required}>
        <div className="source-doc-list">
          {items.map((item, idx) => (
            <div className="source-doc-row" key={idx}>
              <span className="source-doc-num">{idx + 1}</span>
              <input
                ref={el => { inputRefs.current[idx] = el; }}
                type="text"
                value={item}
                required={required && idx === 0}
                placeholder={idx === 0 ? firstPlaceholder : `${itemLabel} ${idx + 1}`}
                maxLength={250}
                onChange={e => updateItem(idx, e.target.value)}
                onKeyDown={e => handleKeyDown(e, idx)}
              />
              {(items.length > 1 || item.trim() !== '') && (
                <button
                  type="button"
                  className="icon-button source-doc-remove"
                  aria-label={`Remove ${itemLabel.toLowerCase()} ${idx + 1}`}
                  onClick={() => removeItem(idx)}
                >
                  <X size={14} />
                </button>
              )}
            </div>
          ))}
          <button
            type="button"
            className="source-doc-add-btn"
            onClick={addItem}
            disabled={items.length >= 20}
          >
            <Plus size={14} />
            {addLabel} ({items.length + 1})
          </button>
        </div>
      </Field>
    </div>
  );
}

function PublishedPlan({ plan, data }) {
  return <div className="published-plan">{plan.kpas.map((kpa, i) => <section className="panel published-kpa" key={kpa.code}><header><span className="kpa-number">{String(i + 1).padStart(2, '0')}</span><div><small>{kpa.code} · {departmentOf(data, kpa.department_id)?.name || 'Department'}{kpa.category ? ` · ${kpa.category}` : ''}</small><h2>{kpa.title}</h2></div><span className="weight-pill">{percent(kpa.weight)}</span></header>{kpa.notes && <p className="published-notes">{kpa.notes}</p>}{kpa.kpis.map(kpi => <InfoDetails key={kpi.code} title={<span className="compact-summary-line"><span>{kpi.title}</span><strong>{percent(kpi.weight)} <small>of KPA</small></strong></span>}><div className="published-targets"><span><Target size={16} /><strong>{kpi.target_value}{kpi.target_unit === 'percent' ? '%' : ` ${kpi.target_unit}`}</strong><small>Target</small></span><span>{kpi.frequency}</span><span>{kpi.direction === 'lower' ? 'Lower is better' : 'Higher is better'}</span></div>{kpi.source_document && <p className="published-notes" style={{ whiteSpace: 'pre-line' }}><strong>Source document for evaluation:</strong>{'\n'}{kpi.source_document}</p>}{kpi.notes && <p className="published-notes">{kpi.notes}</p>}<InfoDetails title={`Activities (${kpi.activities.length})`}><ul className="published-activities">{kpi.activities.map(activity => <li key={activity.code}><CheckCircle2 size={16} /><div><strong>{activity.title}</strong><small>{activity.code}{(activity.execution_mode || 'delivery') === 'operational' ? ` · Operational / SLA${activity.sla_hours ? ` (${activity.sla_hours}h)` : ''}` : ''}{activity.due_date ? ` · Due ${activity.due_date}` : ''}</small>{activity.notes && <InfoDetails title="Activity notes"><p>{activity.notes}</p></InfoDetails>}<PublishedSubActivities activity={activity} /></div><span>{percent(activity.weight)}</span></li>)}</ul></InfoDetails></InfoDetails>)}</section>)}</div>;
}

function VersionHistory({ versions, data }) {
  const labels = { title: 'Title', weight: 'Weight', target_value: 'Target', target_unit: 'Unit', frequency: 'Frequency', direction: 'Direction', source_document: 'Source document for evaluation', execution_mode: 'Execution mode', sla_hours: 'SLA target (hours)', due_date: 'Due date', notes: 'Notes', category: 'Scorecard category', department_id: 'Department', display_order: 'Order', is_active: 'Included in plan', parent_id: 'Parent responsibility' };
  const display = (field, value) => value === null || value === undefined || value === '' ? 'Not set' : field === 'weight' ? percent(value) : field === 'department_id' ? departmentOf(data, value)?.name || 'Department changed' : field === 'parent_id' ? 'Placement updated' : field === 'is_active' ? (Number(value) ? 'Yes' : 'No') : String(value);
  return <div className="modal-body version-history">{!versions.length ? <Empty icon={History} title="No revisions yet" text="Saved changes will appear here." /> : versions.map(version => <section className="version-entry" key={version.id}><div className="version-entry-heading"><span className={`version-icon ${version.event === 'published' ? 'version-published' : ''}`}>{version.event === 'published' ? <Send size={17} /> : <Save size={17} />}</span><div><h3>Version {version.version} <Badge tone={version.event === 'published' ? 'mint' : 'neutral'}>{version.event === 'published' ? 'Published' : version.event === 'created' ? 'Draft created' : 'Draft updated'}</Badge></h3><p>{version.actor_name} · {dateLabel(version.created_at)}</p></div></div>{version.changes.length > 0 ? <div className="version-changes">{version.changes.map((change, i) => <details key={`${change.code}-${i}`}><summary><Badge tone={change.type === 'added' ? 'mint' : change.type === 'removed' ? 'draft' : 'neutral'}>{change.type}</Badge><span><small>{change.code}</small>{change.title}</span>{Object.keys(change.fields).length > 0 && <ChevronRight size={14} />}</summary>{Object.entries(change.fields).length > 0 && <dl>{Object.entries(change.fields).map(([field, values]) => <div key={field}><dt>{labels[field] || field}</dt><dd><span>{display(field, values.before)}</span><ArrowRight size={12} /><strong>{display(field, values.after)}</strong></dd></div>)}</dl>}</details>)}</div> : <p className="version-publication-note">{version.event === 'published' ? 'The saved plan became available to its owner.' : 'The personal plan was created.'}</p>}</section>)}</div>;
}


