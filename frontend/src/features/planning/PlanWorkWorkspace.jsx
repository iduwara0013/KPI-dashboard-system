import { Suspense, lazy, useEffect, useState } from 'react';
import { ClipboardList, GitBranch, Link2, LoaderCircle, RefreshCw, Search, Target } from 'lucide-react';
import { request } from '../../services/api.js';
import { Badge, Empty, ErrorBox, Modal } from '../../components/ui.jsx';
import MixedAssignmentForm from '../delivery/MixedAssignmentForm.jsx';
/* LEGACY TASK-DIVISION (commented out per request — uncomment with breakdown buttons below to re-enable):
import BreakdownForm from '../delivery/BreakdownForm.jsx';
*/
import { same, pct } from '../delivery/deliveryFormat.js';
import './plan-work.css';

const KpiAlignmentModal = lazy(() => import('../alignment/KpiAlignmentModal.jsx'));
const KpiTraceModal = lazy(() => import('../alignment/KpiTraceModal.jsx'));

export default function PlanWorkWorkspace({ onOpenPlan }) {
  const [data, setData] = useState(null), [error, setError] = useState(null), [modal, setModal] = useState(null);
  const [alignTarget, setAlignTarget] = useState(null), [traceTarget, setTraceTarget] = useState(null);
  const [department, setDepartment] = useState(''), [query, setQuery] = useState(''), [year, setYear] = useState('');
  const [message, setMessage] = useState(''), [loading, setLoading] = useState(false);
  async function load() {
    setLoading(true);
    try { setData(await request('/planning/work')); setError(null); }
    catch (err) { setError(err); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);
  async function saved(text) { await load(); setModal(null); setMessage(text); }
  const person = id => data?.people.find(row => same(row.id, id));
  const name = id => { const found = person(id); return found ? `${found.employee_number} · ${found.name}` : 'Not assigned'; };
  const matches = row => (!department || same(department, row.department_id)) && (!year || same(year, row.year))
    && `${row.kpi_title} ${row.kpa_title} ${row.plan_code} ${name(row.owner_id)} ${name(row.delegation?.assignee_id)}`.toLowerCase().includes(query.trim().toLowerCase());
  function recipients(row) {
    const members = data.people.filter(item => same(item.department_id, row.department_id));
    return {
      managers: members.filter(item => item.responsibility === 'manager' && data.reporting.some(link => same(link.department_id, row.department_id) && same(link.manager_id, row.owner_id) && same(link.user_id, item.id))),
      employees: members.filter(item => item.responsibility === 'employee' && reachable(item.id, row.owner_id, row.department_id)),
    };
  }
  function reachable(id, owner, departmentId) {
    const pending = [owner], seen = new Set();
    for (let index = 0; index < pending.length; index++) {
      if (seen.has(String(pending[index]))) continue;
      seen.add(String(pending[index]));
      for (const link of data.reporting.filter(link => same(link.department_id, departmentId) && same(link.manager_id, pending[index]))) {
        if (same(link.user_id, id)) return true;
        pending.push(link.user_id);
      }
    }
    return false;
  }
  function branches(parent) {
    if (!parent) return null;
    const tasks = data.breakdowns.filter(row => row.task_branch && same(row.assignment_id, parent.id));
    function list(parentId = null) {
      return tasks.filter(row => same(row.parent_task_id ?? '', parentId ?? '')).map(task => <li key={task.id}>
        <div className="plan-work-task"><div><strong>{task.activity}</strong><small>{name(task.responsible_id)} · {pct(task.weight)} of parent · {pct(task.personal_weight)} of original plan · {Number(task.confirmed_progress || 0)}% approved · {task.status}</small></div>
          {/* LEGACY TASK-DIVISION (commented out per request — uncomment to re-enable subtask splitting):
          {task.can_edit && <button className="btn btn-secondary btn-small" disabled={loading} onClick={() => setModal({ kind: 'breakdown', row: task })}>{task.breakdown_locked ? 'View breakdown' : task.tasks.length ? 'Edit subtasks' : 'Divide work'}</button>}
          */}
        </div>{task.tasks.length > 0 && <ul>{list(task.id)}</ul>}
      </li>);
    }
    return <div className="plan-work-breakdown"><div className="plan-work-task"><span>Activity owner: <strong>{name(parent.responsible_id)}</strong></span>
      {/* LEGACY TASK-DIVISION (commented out per request — uncomment to re-enable adding/editing task breakdowns):
      {parent.can_edit && <button className="btn btn-secondary btn-small" disabled={loading} onClick={() => setModal({ kind: 'breakdown', row: parent })}>{parent.breakdown_locked ? 'View task breakdown' : parent.tasks.length ? 'Edit task breakdown' : 'Add tasks'}</button>}
      */}
    </div>{tasks.length > 0 && <ul>{list()}</ul>}</div>;
  }
  const years = [...new Set((data?.kpis || []).map(row => row.year))].sort((a, b) => b - a);
  const responsible = modal && person(modal.kind === 'breakdown' ? modal.row.responsible_id : modal.row.owner_id);
  /* LEGACY TASK-DIVISION employees list (uncomment with BreakdownForm to re-enable):
  const employees = modal && data.people.filter(item => same(item.department_id, modal.row.department_id) && !same(item.id, responsible?.id)
    && data.reporting.some(link => same(link.department_id, modal.row.department_id) && same(link.user_id, item.id) && same(link.manager_id, responsible?.id)));
  */
  return <>
    <div className="page-heading page-heading-compact"><h1>Work assignments</h1><button className="btn btn-secondary" disabled={loading} onClick={load}><RefreshCw size={16} />Refresh</button></div>
    <ErrorBox error={error} />{message && <p className="form-note" role="status">{message}</p>}
    <div className="plan-filters"><label className="plan-search"><Search size={17} /><input aria-label="Search work assignments" placeholder="Search KPI, name or EPF" value={query} onChange={event => setQuery(event.target.value)} /></label>
      <select aria-label="Work department" value={department} onChange={event => setDepartment(event.target.value)}><option value="">My editor departments</option>{data?.departments.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select>
      <select aria-label="Work year" value={year} onChange={event => setYear(event.target.value)}><option value="">All years</option>{years.map(value => <option key={value}>{value}</option>)}</select>
    </div>
    {!data ? loading ? <p><LoaderCircle className="spin" />Loading assignments…</p> : null : !data.kpis.filter(matches).length ? <Empty icon={ClipboardList} title="No published work in this view" text="Create and publish a department plan to assign its KPIs and activities." /> : <>
      {(() => {
        const scMap = new Map();
        for (const kpi of data.kpis.filter(matches)) {
          if (!kpi.can_edit) continue;
          const cat = String(kpi.kpa_category || '').trim() || 'General';
          const key = `${kpi.plan_id}:${kpi.department_id}:${cat.toLowerCase()}`;
          if (!scMap.has(key)) scMap.set(key, { key, plan_id: kpi.plan_id, department_id: kpi.department_id, owner_id: kpi.owner_id, source_revision: kpi.source_revision, year: kpi.year, category: cat, kpi_count: 0, activity_count: 0, personal_weight: 0 });
          const entry = scMap.get(key);
          entry.kpi_count += 1;
          entry.activity_count += kpi.activities.length;
          entry.personal_weight += Number(kpi.personal_weight || 0);
        }
        const scList = [...scMap.values()];
        return scList.length > 0 && (
          <section className="panel" style={{ marginBottom: 14, padding: 14 }}>
            <div style={{ marginBottom: 8 }}><strong>Assign by Balanced Scorecard (share among 2–3+ people)</strong><small style={{ display: 'block', color: '#64748b' }}>Assign an entire Balanced Scorecard category (e.g., Finance) to multiple co-owners in one click.</small></div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {scList.map(sc => (
                <button key={sc.key} type="button" className="btn btn-secondary btn-small" disabled={loading} onClick={() => setModal({ kind: 'scorecard', row: sc })}>
                  Assign {sc.category} ({sc.kpi_count} KPI{sc.kpi_count === 1 ? '' : 's'} · {pct(sc.personal_weight)})
                </button>
              ))}
            </div>
          </section>
        );
      })()}
      {data.kpis.filter(matches).map(kpi => <section className="panel plan-work-kpi" key={`${kpi.plan_id}:${kpi.kpi_code}`}>
      <div className="panel-heading"><div><small>{kpi.plan_code} · {kpi.year} · {data.departments.find(row => same(row.id, kpi.department_id))?.name}{kpi.kpa_category ? ` · ${kpi.kpa_category}` : ''}</small><h2><Target size={18} />{kpi.kpi_title}</h2><p>Plan owner: {name(kpi.owner_id)} · {pct(kpi.personal_weight)} of their plan</p></div>
        <div className="heading-actions"><button type="button" className="btn btn-secondary btn-small" disabled={loading} onClick={() => setTraceTarget({ planId: kpi.plan_id, kpiCode: kpi.kpi_code, title: kpi.kpi_title })}><GitBranch size={14} />Trace %</button>{kpi.can_edit && <button type="button" className="btn btn-secondary btn-small" disabled={loading} onClick={() => setAlignTarget({ planId: kpi.plan_id, kpiCode: kpi.kpi_code, title: kpi.kpi_title })}><Link2 size={14} />{kpi.aligned_children_count > 0 ? `Linked (${kpi.aligned_children_count})` : 'Link team KPIs'}</button>}{onOpenPlan && <button className="btn btn-secondary" onClick={() => onOpenPlan(kpi.plan_id)}>{kpi.can_edit ? 'Edit plan / add activities' : 'View plan'}</button>}{kpi.can_edit ? <button className="btn btn-secondary" disabled={loading} onClick={() => setModal({ kind: 'kpi', row: kpi })}>{kpi.delegation ? 'Edit KPI owner(s)' : 'Assign KPI'}</button> : <Badge>Department view only</Badge>}</div></div>
      <div className="plan-work-link"><span>Parent KPI</span><strong>{kpi.kpi_title}</strong><span>Recipient(s)</span><strong>{kpi.delegation ? (kpi.delegation.co_owner_ids?.length > 1 ? kpi.delegation.co_owner_ids.map(name).join(', ') : name(kpi.delegation.assignee_id)) : 'Not assigned'}</strong>
        {kpi.delegation && <Badge tone={kpi.valid ? 'mint' : 'draft'}>{kpi.valid ? `${kpi.confirmed_progress}% approved` : 'Assignment needs review'}</Badge>}</div>
      <details><summary>Activities ({kpi.activities.length})</summary>{data.activities.filter(row => row.plan_id === kpi.plan_id && row.kpi_code === kpi.kpi_code).map(row => {
        const parent = row.assignment && data.breakdowns.find(item => !item.task_branch && same(item.id, row.assignment.id));
        const coNames = row.assignment?.co_owner_ids?.length > 1 ? ` · Shared (${row.assignment.co_owner_ids.map(name).join(', ')})` : '';
        return <article className="plan-work-activity" key={row.activity_code}><div className="plan-work-task"><div><h3>{row.activity}</h3><small>{pct(row.activity_weight)} within KPI · {pct(row.personal_weight)} of original plan · {Number(row.assignment?.confirmed_progress || 0)}% approved{coNames}</small></div>
          {row.can_edit && <button className="btn btn-secondary btn-small" disabled={loading} onClick={() => setModal({ kind: 'activity', row })}>{row.assignment ? 'Edit / share activity' : 'Assign activity'}</button>}</div>
          {(row.source_changed || !row.assignee_eligible) && <p className="delivery-warning">Source or reporting changed. Review the assignment.</p>}{branches(parent)}</article>;
      })}</details>
    </section>)}</>}
    {modal && responsible && <Modal title={modal.kind === 'scorecard' ? `Balanced Scorecard · ${modal.row.category}` : modal.kind === 'kpi' ? 'KPI assignment' : 'Activity assignment'} subtitle={modal.row.activity || modal.row.kpi_title || modal.row.category} onClose={() => setModal(null)}>
      {/* LEGACY TASK-DIVISION modal branch (uncomment with BreakdownForm to re-enable):
      modal.kind === 'breakdown' ? <BreakdownForm parent={modal.row} data={{ employees }} session={responsible} planning apiBase="/planning/work" onClose={() => setModal(null)} onSaved={saved} /> :
      */}
      <MixedAssignmentForm kind={modal.kind} row={modal.row} {...recipients(modal.row)} session={responsible} planning apiBase="/planning/work" onClose={() => setModal(null)} onSaved={saved} />
    </Modal>}
    {alignTarget && <Suspense fallback={null}><KpiAlignmentModal planId={alignTarget.planId} kpiCode={alignTarget.kpiCode} title={alignTarget.title} onClose={() => setAlignTarget(null)} onSaved={async text => { setAlignTarget(null); await load(); setMessage(text); }} /></Suspense>}
    {traceTarget && <Suspense fallback={null}><KpiTraceModal planId={traceTarget.planId} kpiCode={traceTarget.kpiCode} title={traceTarget.title} onClose={() => setTraceTarget(null)} /></Suspense>}
  </>;
}
