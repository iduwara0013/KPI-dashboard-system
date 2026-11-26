import { useState } from 'react';
import { Send, Users } from 'lucide-react';
import { ErrorBox, Field } from '../../components/ui.jsx';
import { request } from '../../services/api.js';
import WorkSource from './WorkSource.jsx';
import { same } from './deliveryFormat.js';

export default function ActivityAssignmentForm({ parent, data, session, onClose, onSaved }) {
  const existingTask = parent.tasks?.[0];
  const initialIds = existingTask?.co_owner_ids?.length
    ? existingTask.co_owner_ids.map(String)
    : existingTask?.assignee_id
      ? [String(existingTask.assignee_id)]
      : [String(session.id)];
  const [selectedIds, setSelectedIds] = useState(initialIds);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const candidates = [
    { id: session.id, employee_number: session.employee_number || '', name: `Keep with me · ${session.name}`, designation: 'Self' },
    ...data.employees.filter(person => same(person.department_id, parent.department_id)),
  ];

  const toggle = id => {
    const key = String(id);
    setSelectedIds(prev => prev.includes(key) ? prev.filter(x => x !== key) : [...prev, key]);
  };

  async function submit(event) {
    event.preventDefault();
    if (selectedIds.length === 0) {
      setError(new Error('Select at least one person (1, 2 or more co-owners).'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const assignmentId = parent.work_assignment_id || parent.id;
      const res = await request(`/delivery/assignments/${assignmentId}/co-owners`, {
        method: 'POST',
        body: {
          version: parent.version,
          parent_task_id: parent.task_branch ? parent.id : null,
          assignee_ids: selectedIds.map(Number),
          due_date: parent.due_date || null,
          instructions: parent.instructions || null,
        },
      });
      await onSaved(res.message || 'Activity owners saved.');
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <div className="modal-body">
        <ErrorBox error={error} />
        <WorkSource row={parent} />
        <Field label={`Activity owner(s) — ${selectedIds.length} selected`} required hint="Select 1 person or multiple co-owners who will look after this activity together.">
          <div style={{ maxHeight: 230, overflowY: 'auto', border: '1px solid #d7dee8', borderRadius: 10, padding: 6, background: '#fff', display: 'flex', flexDirection: 'column', gap: 4 }}>
            {candidates.map(person => {
              const checked = selectedIds.includes(String(person.id));
              return (
                <label
                  key={person.id}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px', borderRadius: 8, cursor: 'pointer',
                    background: checked ? '#f0fdf4' : 'transparent', border: checked ? '1px solid #86efac' : '1px solid transparent',
                  }}
                >
                  <input type="checkbox" disabled={busy} checked={checked} onChange={() => toggle(person.id)} />
                  <span style={{ fontSize: 13.5 }}>
                    <strong>{person.employee_number ? `${person.employee_number} · ` : ''}{person.name}</strong>
                    {person.designation && person.designation !== 'Self' && <small style={{ display: 'block', color: '#64748b' }}>{person.designation}</small>}
                  </span>
                </label>
              );
            })}
          </div>
        </Field>
        <div className="form-note">
          <Users size={17} />
          <span>
            {selectedIds.length > 1
              ? `Shared among ${selectedIds.length} co-owners: everyone shares the exact same score and any co-owner can update or submit completion proof.`
              : 'Assign this complete activity to 1 person, keep it yourself, or tick multiple people to share it.'}
          </span>
        </div>
      </div>
      <div className="modal-footer">
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" disabled={busy}>
          <Send size={16} />{selectedIds.length > 1 ? `Share with ${selectedIds.length} co-owners` : 'Save activity owner'}
        </button>
      </div>
    </form>
  );
}
