import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Maximize2, Minimize2, MousePointer2, Network, Save, Search, X } from 'lucide-react';
import { request } from '../../services/api.js';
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
    return () => window.removeEventListener('beforeunload', confirmLeave);
  }, [dirty]);

  function chooseDepartment(value) {
    if (dirty || busy) return;
    if (value !== 'overall' && !editableDepartments.some(item => String(item.id) === String(value))) return;
    setDepartmentId(value);
    setSelected(null);
    setMembersOpen(false);
    setMessage('');
    setError(null);
    setMemberQuery('');
    setExpanded(value !== 'overall');
  }

  function updatePerson(changes) {
    const next = { managerIds: currentManagers, responsibility: person.responsibility, ...changes };
    setDraft(previous => {
      const updated = { ...previous };
      const original = previous[person.id]?.expected ?? savedManagers(person.id);
      const sameManagers = next.managerIds.length === original.length && next.managerIds.every((id, index) => id === original[index]);
      if (sameManagers && next.responsibility === person.saved_responsibility) delete updated[person.id];
      else updated[person.id] = { ...next, expected: original, expectedResponsibility: person.saved_responsibility };
      return updated;
    });
    setError(null);
    setMessage('');
  }

  function chooseManager(managerId, checked) {
    updatePerson({ managerIds: checked ? [...currentManagers, managerId].sort((a, b) => a - b) : currentManagers.filter(id => id !== managerId) });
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

  return <section ref={panel} className={`panel org-chart department-reporting ${expanded ? 'reporting-expanded' : ''}`} role={expanded ? 'dialog' : undefined} aria-modal={expanded ? true : undefined} aria-label={expanded ? `${department?.name || 'Department'} reporting editor` : undefined} onKeyDown={keyboard}>
    <div className="panel-heading"><div>
      <h2><Network size={19} /> {departmentId === 'overall' ? 'Reporting structure' : department?.name}</h2>
      {departmentId === 'overall' && <p>Chairman, Managing Director and departments</p>}
    </div>{departmentId !== 'overall' && <button data-editor-close className="btn btn-secondary" onClick={() => setExpanded(value => !value)}>{expanded ? <Minimize2 size={17} /> : <Maximize2 size={17} />}{expanded ? 'Use compact view' : 'Expand editor'}</button>}</div>
    <ErrorBox error={error} />
    {message && <p className="org-note" role="status">{message}</p>}
    <div className="org-toolbar">
      <label>Department<select value={departmentId} disabled={dirty || busy} onChange={event => chooseDepartment(event.target.value)}>
        <option value="overall">Overall · Company structure</option>
        {editableDepartments.map(department => <option key={department.id} value={department.id}>{department.name}</option>)}
      </select></label>
      {departmentId !== 'overall' && <><button type="button" className="text-button company-back" aria-label="Overall structure" disabled={dirty || busy} onClick={() => chooseDepartment('overall')}><ArrowLeft size={15} />Overall</button><button type="button" className="btn btn-secondary" aria-expanded={membersOpen} onClick={() => setMembersOpen(value => !value)}><Search size={16} />Find person</button></>}
      <span>{departmentId === 'overall' ? (Array.isArray(managedDepartmentIds) ? `${editableDepartments.length} managed · ${departments.length} total departments` : `${departments.length} departments`) : `${people.length} people · ${links.length} reporting links`}</span>
      {dirty && <div className="reporting-actions">
        <button className="btn btn-secondary" disabled={busy} onClick={() => { setDraft({}); setError(null); }}>Discard changes</button>
        <button className="btn btn-primary" disabled={busy} onClick={save}><Save size={16} /> {busy ? 'Saving…' : 'Save changes'}</button>
      </div>}
    </div>
    {dirty && <p className="org-note" role="status">Unsaved changes for {pending.length} {pending.length === 1 ? 'person' : 'people'}. New lines are dashed. Save or discard to switch departments.</p>}
    {departmentId === 'overall' ? <OverallReporting data={data} departments={departments} managedDepartmentIds={managedDepartmentIds} onSelectDepartment={chooseDepartment} /> : <>

    {!people.length ? <Empty icon={Network} title={departmentId ? 'No members in this department' : 'Choose an active department'} text="Department assignments are managed from People." /> : <>
      <div className={`reporting-layout ${membersOpen ? 'reporting-settings-open' : 'reporting-map-only'}`}>
      <div className="reporting-map">
        <ReportingGraph key={departmentId} people={people} links={links.filter(link => people.some(item => item.id === link.manager_id))} showUnassigned editableLayout layoutKey={departmentId}
          selected={selected} onSelect={id => { setSelected(id); setMembersOpen(true); }} />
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
            <legend>Reports to</legend>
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
  </section>;
}
