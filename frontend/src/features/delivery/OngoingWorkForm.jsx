import { useEffect, useState } from 'react';
import { CheckCircle2, LoaderCircle, Plus, Save } from 'lucide-react';
import { request } from '../../services/api.js';
import { Badge, ErrorBox, Field, InfoDetails } from '../../components/ui.jsx';
import { pct, same, statuses } from './deliveryFormat.js';
import './ongoing-work.css';

export default function OngoingWorkForm({ parent, data, session, onClose, onSaved, apiBase = '/delivery' }) {
  const url = `${apiBase}/${parent.task_branch ? 'tasks' : 'assignments'}/${parent.id}/work-items`;
  const [state, setState] = useState(null), [error, setError] = useState(null), [busy, setBusy] = useState(false);
  const blank = { title: '', assignee_id: session.id, points: 1, due_date: '', instructions: '', reason: '' };
  const [form, setForm] = useState(blank), [action, setAction] = useState('add'), [target, setTarget] = useState(null);
  useEffect(() => { let active = true; request(url).then(value => { if (active) setState(value); }).catch(err => { if (active) setError(err); }); return () => { active = false; }; }, [url]);
  const tasks = state?.tasks || [];
  const approved = tasks.filter(row => row.status === 'approved').length;
  const points = tasks.reduce((sum, row) => sum + Number(row.points), 0);
  const projected = points + Number(form.points || 0) - (action === 'edit' ? Number(target?.points || 0) : 0);
  const proposedWeight = projected > 0 ? Number(form.points || 0) / projected : 0;
  function change(field, value) { setForm(previous => ({ ...previous, [field]: value })); }
  function select(row, kind) {
    setTarget(row); setAction(kind); setError(null);
    setForm({ ...blank, title: row.title, assignee_id: row.assignee_id, points: row.points, due_date: row.due_date?.slice(0, 10) || '', instructions: row.instructions || '' });
  }
  async function submit(event) {
    event.preventDefault(); setBusy(true); setError(null);
    try {
      const payload = { action, version: state.version, reason: form.reason, ...(action === 'close_period' ? { period: state.period } : action === 'cancel' ? { task_id: target.id } : {
        title: form.title, assignee_id: Number(form.assignee_id), points: Number(form.points), due_date: form.due_date, instructions: form.instructions || null,
        ...(target ? { task_id: target.id } : {}),
      }) };
      const result = await request(url, { method: 'POST', body: payload });
      await onSaved(result.message);
    } catch (err) { setError(err); } finally { setBusy(false); }
  }
  return <form onSubmit={submit} className="delivery-dialog-form"><div className="modal-body ongoing-work"><ErrorBox error={error} />
    {!state ? <p>{error ? 'Close this dialog and refresh to try again.' : 'Loading current work…'}</p> : <>
      <div className="ongoing-work-summary"><div><small>APPROVED WORK</small><strong>{Number(state.confirmed_progress.toFixed(2))}%</strong><span>{approved} of {tasks.length} items approved</span></div><div><small>TOTAL WORK POINTS</small><strong>{Number(points.toFixed(4))}</strong><span>Weights adjust automatically</span></div></div>
      <p className="kpi-handoff-note">Add work throughout the year. Points set each item share of this activity. New work can lower live completion; completed approvals remain recorded. The annual activity weight stays unchanged.</p>
      {state.blocked_reason && <p className="delivery-warning">{state.blocked_reason}</p>}
      {tasks.some(row => row.work_points == null) && <p className="form-note">Existing fixed weights are shown as equivalent points (50% = 50 points). Saving an item converts this branch to ongoing work.</p>}
      <div className="ongoing-work-items">{tasks.map(row => <article key={row.id}><div><strong>{row.title}</strong><small>{same(row.assignee_id, session.id) ? session.name : data.employees.find(person => same(person.id, row.assignee_id))?.name || `Owner ${row.assignee_id}`} · Due {row.due_date?.slice(0, 10) || 'Not set'}</small><Badge>{statuses[row.status] || row.status}</Badge></div><div><strong>{pct(row.weight)}</strong><small>{row.points} points</small></div>{state.can_manage && !state.blocked_reason && !row.protected && <div className="ongoing-work-actions"><button type="button" className="text-button" disabled={busy} onClick={() => select(row, 'edit')}>Edit item</button><button type="button" className="text-button danger" disabled={busy || tasks.length <= 1} onClick={() => select(row, 'cancel')}>Cancel item</button></div>}</article>)}</div>
      {state.can_manage && !state.blocked_reason && <fieldset disabled={busy} className="delivery-fieldset">
        <div className="ongoing-work-toolbar"><button type="button" className={`btn ${action === 'add' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => { setAction('add'); setTarget(null); setForm(blank); }}><Plus size={15} />Add work item</button><button type="button" className="btn btn-secondary" disabled={!tasks.length || state.periods.some(row => row.period === state.period)} onClick={() => { setAction('close_period'); setTarget(null); setForm(blank); }}>Close {state.period} review snapshot</button></div>
        <h3>{action === 'close_period' ? 'Save an immutable review snapshot' : action === 'cancel' ? `Cancel ${target?.title}` : action === 'edit' ? 'Edit unstarted work item' : 'New work item'}</h3>
        {action === 'close_period' ? <p>This records the cumulative work and completion at review closure for {state.period}. Future items will change live completion, while this saved result remains unchanged.</p> : action === 'cancel' ? <p>This removes the unstarted item from live allocation and recalculates the other shares. Its details remain in the audit log.</p> : <>
          <Field label="Work item title" required><input required maxLength={500} value={form.title} onChange={event => change('title', event.target.value)} placeholder="Describe the actual work that arrived" /></Field>
          <div className="form-grid"><Field label="Work item owner" required><select value={form.assignee_id} onChange={event => change('assignee_id', event.target.value)}><option value={session.id}>Keep with me · {session.name}</option>{data.employees.filter(person => same(person.department_id, parent.department_id)).map(person => <option key={person.id} value={person.id}>{person.employee_number} · {person.name}</option>)}</select></Field><Field label="Work points" required hint="For example: small 1, medium 2, large 3."><input required type="number" min="0.01" max="10000" step="0.01" value={form.points} onChange={event => change('points', event.target.value)} /></Field><Field label="Work item deadline" required><input required type="date" max={parent.due_date?.slice(0, 10) || undefined} value={form.due_date} onChange={event => change('due_date', event.target.value)} /></Field><Field label="Work instructions"><textarea rows={2} maxLength={2000} value={form.instructions} onChange={event => change('instructions', event.target.value)} /></Field></div>
          <p className="ongoing-work-preview">This item will carry approximately <strong>{pct(proposedWeight)}</strong> of the current activity work.</p>
        </>}
        <Field label={action === 'close_period' ? 'Review closure note' : 'Reason for this work change'} required><textarea required rows={2} maxLength={1000} value={form.reason} onChange={event => change('reason', event.target.value)} /></Field>
      </fieldset>}
      <InfoDetails title={`Saved review snapshots (${state.periods.length})`}>{state.periods.map(row => <div className="ongoing-work-period" key={row.id}><strong>{row.period} · {row.snapshot.confirmed_progress}% approved</strong><p>{row.snapshot.approved_count} of {row.snapshot.total_count} work items approved · Closed {row.closed_at}</p><ul>{row.snapshot.tasks.map(item => <li key={item.id}>{item.title} · {pct(item.weight)} · {item.status}</li>)}</ul></div>)}</InfoDetails>
    </>}
  </div><div className="modal-footer"><span className="delivery-footer-note"><CheckCircle2 size={15} />Changes keep an audit history</span><button type="button" disabled={busy} className="btn btn-secondary" onClick={onClose}>{state?.blocked_reason || !state?.can_manage ? 'Close' : 'Cancel'}</button>{state && state.can_manage && !state.blocked_reason && <button className="btn btn-primary" disabled={busy}>{busy ? <LoaderCircle size={16} className="spin" /> : <Save size={16} />}{action === 'close_period' ? 'Save review snapshot' : action === 'cancel' ? 'Confirm cancellation' : 'Save work item'}</button>}</div></form>;
}
