import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Link2, Maximize2, Minimize2, MousePointer2, Network, Save, Search, X } from 'lucide-react';
import { request } from '../../services/api.js';
import { registerNavigationGuard } from '../../services/navigationGuard.js';
import { Avatar, Empty, ErrorBox, Field } from '../../components/ui.jsx';
import { AdminPhotoField } from '../../components/ProfilePhotoControl.jsx';
import { ReportingGraph, reportingRoles } from './OrganizationChart.jsx';
import OverallReporting from './OverallReporting.jsx';
import './department-reporting.css';

function wouldCreateCycle(links, managerId, userId) {
  const pending = [managerId];
  const seen = new Set();
  for (const id of pending) {
    if (id === userId) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const link of links) {
      if (link.user_id === id) pending.push(link.manager_id);
    }
  }
  return false;
}

export default function DepartmentReporting({ data, managedDepartmentIds = null, onSaved, onPhotoUpdated }) {
  const departments = data.departments.filter(department => department.is_active);
  const editableDepartments = Array.isArray(managedDepartmentIds)
    ? departments.filter(department => managedDepartmentIds.map(Number).includes(Number(department.id)))
    : departments;
  const [departmentId, setDepartmentId] = useState('overall');
  const [selected, setSelected] = useState(null);
  const [draft, setDraft] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [message, setMessage] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [memberQuery, setMemberQuery] = useState('');
  const [membersOpen, setMembersOpen] = useState(false);
  const [connectMode, setConnectMode] = useState(false);
  const [connectSourceId, setConnectSourceId] = useState(null);
  const editor = useRef(null);
  const panel = useRef(null);
  const people = data.memberships.filter(membership => String(membership.department_id) === departmentId)
    .flatMap(membership => {
      const user = data.users.find(person => Number(person.id) === Number(membership.user_id));
      return user && !['md', 'dept_admin'].includes(user.system_role) ? [{
        id: Number(user.id), name: user.name, employee_number: user.employee_number, is_active: user.is_active,
        designation: user.designation, system_role: user.system_role, avatar_url: user.avatar_url || null,
        responsibility: draft[user.id]?.responsibility ?? membership.responsibility,
        saved_responsibility: membership.responsibility, responsibility_title: membership.responsibility_title,
      }] : [];
    }).sort((a, b) => a.name.localeCompare(b.name));
  const saved = data.reporting.filter(link => String(link.department_id) === departmentId)
    .map(link => ({ user_id: Number(link.user_id), manager_id: Number(link.manager_id) }))
    .filter(link => people.some(item => item.id === link.user_id) && people.some(item => item.id === link.manager_id));
  const savedManagers = id => saved.filter(link => link.user_id === id).map(link => link.manager_id).sort((a, b) => a - b);
  const pending = Object.keys(draft);
  const dirty = pending.length > 0;
  const links = [...saved.filter(link => !Object.hasOwn(draft, link.user_id)), ...pending.flatMap(id =>
    draft[id].managerIds.map(managerId => ({ user_id: Number(id), manager_id: managerId, pending: !draft[id].expected.includes(managerId) })))];
  const person = people.find(item => item.id === selected);
  const currentManagers = person ? draft[person.id]?.managerIds ?? savedManagers(person.id) : [];
  const candidates = people.filter(item => item.id !== selected && (
    currentManagers.includes(item.id) || (item.is_active && ['hof', 'manager'].includes(item.responsibility))
  ));
  const department = departments.find(item => String(item.id) === departmentId);
  const matchingPeople = people.filter(item => item.id === selected || `${item.name} ${item.employee_number} ${item.designation}`.toLowerCase().includes(memberQuery.trim().toLowerCase()));

  useEffect(() => {
    if (!expanded) return;
    const previousOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement;
    document.body.style.overflow = 'hidden';
    panel.current?.querySelector('[data-editor-close]')?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [expanded]);

  function keyboard(event) {
    if (!expanded) return;
    if (event.key === 'Escape') { event.preventDefault(); setExpanded(false); }
    if (event.key !== 'Tab') return;
    const focusable = [...panel.current.querySelectorAll('button:not([disabled]), select:not([disabled]), input:not([disabled]), [tabindex="0"]')].filter(node => node.getClientRects().length);
    const first = focusable[0], last = focusable.at(-1);
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  }

  useEffect(() => {
    if (!dirty) return;
    function confirmLeave(event) {
      event.preventDefault();
      event.returnValue = '';
    }
    window.addEventListener('beforeunload', confirmLeave);
    const unregister = registerNavigationGuard(proceed => {
      if (window.confirm('You have unsaved reporting changes. Discard them and leave?')) proceed();
    });
    return () => {
      window.removeEventListener('beforeunload', confirmLeave);
      unregister();
    };
  }, [dirty]);

  function chooseDepartment(value) {
    if (dirty || busy) return;
    if (value !== 'overall' && !editableDepartments.some(item => String(item.id) === String(value))) return;
    setDepartmentId(value);
    setSelected(null);
    setMembersOpen(false);
    setConnectMode(false);
    setConnectSourceId(null);
    setMessage('');
    setError(null);
    setMemberQuery('');
    setExpanded(value !== 'overall');
  }

  function updatePersonById(targetPerson, changes) {
    if (!targetPerson) return;
    const existingManagers = draft[targetPerson.id]?.managerIds ?? savedManagers(targetPerson.id);
    const next = { managerIds: existingManagers, responsibility: targetPerson.responsibility, ...changes };
    setDraft(previous => {
      const updated = { ...previous };
      const original = previous[targetPerson.id]?.expected ?? savedManagers(targetPerson.id);
      const sameManagers = next.managerIds.length === original.length && next.managerIds.every((id, index) => id === original[index]);
      if (sameManagers && next.responsibility === targetPerson.saved_responsibility) delete updated[targetPerson.id];
      else updated[targetPerson.id] = { ...next, expected: original, expectedResponsibility: targetPerson.saved_responsibility };
      return updated;
    });
    setError(null);
    setMessage('');
  }

  function updatePerson(changes) {
    updatePersonById(person, changes);
  }

  function chooseManager(managerId, checked) {
    updatePerson({ managerIds: checked ? [...currentManagers, managerId].sort((a, b) => a - b) : currentManagers.filter(id => id !== managerId) });
  }

  function canAssignManager(employeeId, managerId) {
    const emp = people.find(item => item.id === Number(employeeId));
    const mgr = people.find(item => item.id === Number(managerId));
    if (!emp || !mgr || emp.id === mgr.id) return { ok: false, reason: 'Choose a different person.' };
    const existing = draft[emp.id]?.managerIds ?? savedManagers(emp.id);
    if (existing.includes(mgr.id)) return { ok: false, already: true };
    if (!mgr.is_active || !['hof', 'manager'].includes(mgr.responsibility)) {
      return { ok: false, reason: 'Only HOF or Manager/Supervisor roles can supervise.' };
    }
    if (wouldCreateCycle(links, mgr.id, emp.id)) {
      return { ok: false, reason: 'Circular reporting is not allowed.' };
    }
    if (existing.length >= 10) {
      return { ok: false, reason: 'Maximum 10 supervisors reached.' };
    }
    return { ok: true };
  }

  function assignManagerFromMap(employeeId, managerId, { additive = false, toggle = false } = {}) {
    const emp = people.find(item => item.id === Number(employeeId));
    const mgr = people.find(item => item.id === Number(managerId));
    if (!emp || !mgr) return { ok: false, message: 'Person not found in this department.' };
    const existing = draft[emp.id]?.managerIds ?? savedManagers(emp.id);

    if (existing.includes(mgr.id)) {
      if (toggle) {
        updatePersonById(emp, { managerIds: existing.filter(id => id !== mgr.id) });
        setSelected(emp.id);
        return { ok: true, message: `Removed ${mgr.name} as supervisor for ${emp.name} (unsaved)` };
      }
      return { ok: true, message: `${emp.name} already reports to ${mgr.name}` };
    }

    const check = canAssignManager(emp.id, mgr.id);
    if (!check.ok) return { ok: false, message: check.reason };

    const nextManagers = additive
      ? [...existing, mgr.id].sort((a, b) => a - b)
      : [mgr.id];
    updatePersonById(emp, { managerIds: nextManagers });
    setSelected(emp.id);
    const verb = additive ? 'Added' : existing.length > 0 ? 'Moved' : 'Assigned';
    const text = additive
      ? `${verb} ${mgr.name} as co-supervisor for ${emp.name} (click Save changes)`
      : `${verb} ${emp.name} → reports to ${mgr.name} (click Save changes)`;
    return { ok: true, message: text };
  }

  async function save() {
    setBusy(true);
    setError(null);
    setMessage('');
    try {
      const result = await request(`/admin/departments/${departmentId}/reporting`, {
        method: 'PUT', body: { changes: pending.map(id => ({
          user_id: Number(id), manager_ids: draft[id].managerIds, expected_manager_ids: draft[id].expected,
          ...(people.find(item => item.id === Number(id))?.system_role === 'member' ? {
            responsibility: draft[id].responsibility, expected_responsibility: draft[id].expectedResponsibility,
          } : {}),
        })) },
      });
      onSaved(departmentId, result.links, result.memberships);
      setDraft({});
      setMessage('Reporting changes saved.');
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  const totalReportingLinks = data.reporting.length;
  const hofDeptCount = departments.filter(dept => {
    const summary = data.department_summaries?.[dept.id];
    if (summary && Array.isArray(summary.heads) && summary.heads.length > 0) return true;
    return data.memberships.some(m => String(m.department_id) === String(dept.id) && m.responsibility === 'hof' && data.users.find(u => Number(u.id) === Number(m.user_id))?.is_active);
  }).length;
  const needsHofCount = Math.max(0, departments.length - hofDeptCount);

  return <section ref={panel} className={`org-chart department-reporting ${expanded ? 'reporting-expanded' : ''}`} role={expanded ? 'dialog' : undefined} aria-modal={expanded ? true : undefined} aria-label={expanded ? `${department?.name || 'Department'} reporting editor` : undefined} onKeyDown={keyboard}>
    {/* Executive Hero Banner */}
    <div className={`reporting-hero ${expanded ? 'is-compact' : ''}`}>
      <div className="reporting-hero-copy">
        <div className="people-dir-eyebrow">
          <Network size={13} /> {departmentId === 'overall' ? 'Organization Hierarchy' : `Department Reporting · ${department?.code || ''}`}
        </div>
        <h1>{departmentId === 'overall' ? 'Reporting Structure' : department?.name}</h1>
        <div className="people-dir-metrics">
          {departmentId === 'overall' ? (
            <>
              <span className="people-dir-metric">{departments.length} Departments</span>
              <span className="people-dir-metric"><span className="people-dir-metric-dot is-green" /> {hofDeptCount} HOF Connected</span>
              {needsHofCount > 0 && <span className="people-dir-metric"><span className="people-dir-metric-dot is-amber" /> {needsHofCount} Needs HOF</span>}
              <span className="people-dir-metric"><span className="people-dir-metric-dot is-purple" /> {totalReportingLinks} Reporting Links</span>
              {Array.isArray(managedDepartmentIds) && <span className="people-dir-metric">{editableDepartments.length} Managed</span>}
            </>
          ) : (
            <>
              <span className="people-dir-metric">{people.length} People</span>
              <span className="people-dir-metric"><span className="people-dir-metric-dot is-purple" /> {links.length} Reporting Links</span>
              {dirty && <span className="people-dir-metric"><span className="people-dir-metric-dot is-amber" /> {pending.length} Unsaved</span>}
            </>
          )}
        </div>
      </div>

      <div className="reporting-hero-actions">
        <label className="reporting-hero-select">
          <span className="sr-only">Choose department</span>
          <select value={departmentId} disabled={dirty || busy} onChange={event => chooseDepartment(event.target.value)}>
            <option value="overall">Overall · Company structure</option>
            {editableDepartments.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>

        {departmentId !== 'overall' && (
          <>
            <button type="button" className="bento-hero-btn" aria-label="Overall structure" disabled={dirty || busy} onClick={() => chooseDepartment('overall')}>
              <ArrowLeft size={15} /> Overall
            </button>
            <button type="button" className={`bento-hero-btn ${membersOpen ? 'is-active' : ''}`} aria-expanded={membersOpen} onClick={() => setMembersOpen(value => !value)}>
              <Search size={15} /> Find person
            </button>
            <button type="button" data-editor-close className="bento-hero-btn" onClick={() => setExpanded(value => !value)}>
              {expanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
              {expanded ? 'Compact' : 'Expand'}
            </button>
          </>
        )}

        {dirty && (
          <>
            <button type="button" className="bento-hero-btn" disabled={busy} onClick={() => { setDraft({}); setError(null); }}>Discard</button>
            <button type="button" className="bento-hero-btn is-primary" disabled={busy} onClick={save}><Save size={15} /> {busy ? 'Saving…' : 'Save changes'}</button>
          </>
        )}
      </div>
    </div>

    <div className="reporting-surface">
      <ErrorBox error={error} />
      {message && <p className="org-note" role="status">{message}</p>}
      {dirty && <p className="org-note" role="status">Unsaved changes for {pending.length} {pending.length === 1 ? 'person' : 'people'}. New lines are dashed. Save or discard to switch departments.</p>}
      {departmentId === 'overall' ? <OverallReporting data={data} departments={departments} managedDepartmentIds={managedDepartmentIds} onSelectDepartment={chooseDepartment} /> : <>

      {!people.length ? <Empty icon={Network} title={departmentId ? 'No members in this department' : 'Choose an active department'} text="Department assignments are managed from People." /> : <>
        <div className={`reporting-layout ${membersOpen ? 'reporting-settings-open' : 'reporting-map-only'}`}>
        <div className="reporting-map">
          <ReportingGraph
            key={departmentId}
            people={people}
            links={links.filter(link => people.some(item => item.id === link.manager_id))}
            showUnassigned
            editableLayout
            layoutKey={departmentId}
            selected={selected}
            onSelect={(id, options = {}) => {
              setSelected(id);
              if (options.openPanel !== false) setMembersOpen(true);
            }}
            onAssignManager={assignManagerFromMap}
            canAssignManager={canAssignManager}
            connectMode={connectMode}
            onConnectModeChange={setConnectMode}
            connectSourceId={connectSourceId}
            onConnectSourceChange={setConnectSourceId}
            dirty={dirty}
            pendingCount={pending.length}
            saving={busy}
            onSave={save}
            onDiscard={() => { setDraft({}); setError(null); }}
          />
        </div>
        <div className="reporting-editor" ref={editor} hidden={!membersOpen}>
          <div className="reporting-settings-heading"><h3>Person & reporting</h3><button type="button" className="icon-button" aria-label="Close person settings" onClick={() => setMembersOpen(false)}><X size={19} /></button></div>
          <Field label="Search department members"><input type="search" value={memberQuery} onChange={event => setMemberQuery(event.target.value)} placeholder="Name, EPF or designation" /></Field>
          <Field label="Find a department member">
            <select value={selected ?? ''} onChange={event => setSelected(event.target.value ? Number(event.target.value) : null)}>
              <option value="">Select a person</option>
              {matchingPeople.map(item => <option key={item.id} value={item.id}>{item.name}{item.employee_number ? ` · ${item.employee_number}` : ''}</option>)}
            </select>
          </Field>
          {!person ? <div className="reporting-pick-hint"><MousePointer2 size={25} /><strong>Choose a person</strong><p>Click a card or find a department member above.</p></div> : <div className="reporting-person">
            <div className="org-details"><Avatar name={person.name} src={person.avatar_url} /><div>
              <strong>{person.name}</strong>
              <p>{[person.employee_number, person.responsibility_title || person.designation, reportingRoles[person.responsibility]].filter(Boolean).join(' · ')}</p>
              <small>Reports to: {currentManagers.map(id => people.find(item => item.id === id)?.name ?? 'Former member').join(', ') || 'Unassigned'}</small>
            </div></div>
            {onPhotoUpdated && <AdminPhotoField user={person} compact disabled={busy} onUploaded={(userId, avatarUrl) => {
              onPhotoUpdated(userId, avatarUrl);
              setMessage(avatarUrl ? 'Profile photo updated.' : 'Profile photo removed.');
            }} />}
            <Field label="Workflow access" hint="Set this person’s HOF, manager or employee access in this department.">
              <select disabled={busy || person.system_role !== 'member'} value={person.responsibility}
                onChange={event => updatePerson({ responsibility: event.target.value })}>
                {Object.entries(reportingRoles).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </Field>
            <fieldset disabled={busy} className="reporting-manager-picker">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
                <legend style={{ margin: 0 }}>Reports to</legend>
                <button
                  type="button"
                  className="org-quick-connect-link"
                  onClick={() => {
                    setConnectSourceId(person.id);
                    setConnectMode(true);
                    setMembersOpen(false);
                  }}
                >
                  <Link2 size={12} />Pick on map
                </button>
              </div>
              <div className="manager-options">
                {candidates.map(manager => {
                  const checked = currentManagers.includes(manager.id);
                  const createsCycle = !checked && wouldCreateCycle(links, manager.id, person.id);
                  return <label key={manager.id} className="manager-option">
                    <input type="checkbox" checked={checked} disabled={!checked && (createsCycle || currentManagers.length >= 10)}
                      onChange={event => chooseManager(manager.id, event.target.checked)} />
                    {manager.name}{createsCycle && ' · Circular reporting'}
                  </label>;
                })}
                {!candidates.length && <small>No other active HOF or manager in this department.</small>}
                {currentManagers.filter(id => !people.some(item => item.id === id)).map(id =>
                  <label key={id} className="manager-option"><input type="checkbox" checked onChange={() => chooseManager(id, false)} />Former member</label>)}
              </div>
            </fieldset>
          </div>}
        </div>
        </div>
      </>}
      </>}
    </div>
  </section>;
}
