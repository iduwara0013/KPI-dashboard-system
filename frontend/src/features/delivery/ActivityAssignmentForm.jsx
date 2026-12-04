import { useState } from 'react';
import { Send, Users } from 'lucide-react';
import { ErrorBox, Field } from '../../components/ui.jsx';
import { request } from '../../services/api.js';
import WorkSource from './WorkSource.jsx';
import { same } from './deliveryFormat.js';

function equalSplitPcts(ids) {
  if (!ids.length) return {};
  const base = Math.floor(10000 / ids.length);
  const rem = 10000 - base * ids.length;
  return Object.fromEntries(ids.map((id, index) => [String(id), Number(((base + (index < rem ? 1 : 0)) / 100).toFixed(2))]));
}

function buildInitialState(parent, sessionId) {
  const existingTasks = parent.tasks || [];
  if (existingTasks.length > 0) {
    const ids = [...new Set(existingTasks.map(task => String(task.assignee_id)))];
    const raw = {};
    for (const task of existingTasks) {
      const key = String(task.assignee_id);
      raw[key] = Number(((raw[key] || 0) + Number(task.weight || 0) * 100).toFixed(2));
    }
    const sum = Object.values(raw).reduce((acc, v) => acc + v, 0);
    return { ids, pcts: Math.abs(sum - 100) <= 0.1 ? raw : equalSplitPcts(ids) };
  }
  const ids = [String(sessionId)];
  return { ids, pcts: { [String(sessionId)]: 100 } };
}

export default function ActivityAssignmentForm({ parent, data, session, onClose, onSaved }) {
  const initial = buildInitialState(parent, session.id);
  const [selectedIds, setSelectedIds] = useState(initial.ids);
  const [pcts, setPcts] = useState(initial.pcts);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const candidates = [
    { id: session.id, employee_number: session.employee_number || '', name: `Keep with me · ${session.name}`, designation: 'Self' },
    ...data.employees.filter(person => same(person.department_id, parent.department_id)),
  ];

  const totalPct = Number(selectedIds.reduce((sum, id) => sum + (Number(pcts[id]) || 0), 0).toFixed(2));
  const totalValid = selectedIds.length > 0 && Math.abs(totalPct - 100) <= 0.05 && selectedIds.every(id => Number(pcts[id]) > 0);

  const toggle = id => {
    const key = String(id);
    const nextIds = selectedIds.includes(key) ? selectedIds.filter(x => x !== key) : [...selectedIds, key];
    setSelectedIds(nextIds);
    setPcts(equalSplitPcts(nextIds));
    setError(null);
  };

  const updatePct = (id, value) => {
    setPcts(prev => ({ ...prev, [String(id)]: value }));
    setError(null);
  };

  async function submit(event) {
    event.preventDefault();
    if (selectedIds.length === 0) {
      setError(new Error('Select at least one person.'));
      return;
    }
    if (!totalValid) {
      setError(new Error(`Selected people’s % shares must total 100% (currently ${totalPct}%).`));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const assignmentId = parent.work_assignment_id || parent.id;
      const weights = Object.fromEntries(selectedIds.map(id => [id, Number((Number(pcts[id]) / 100).toFixed(4))]));
      const res = await request(`/delivery/assignments/${assignmentId}/co-owners`, {
        method: 'POST',
        body: {
          version: parent.version,
          parent_task_id: parent.task_branch ? parent.id : null,
          assignee_ids: selectedIds.map(Number),
          weights,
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
        <Field
          label={`Activity owner(s) & % split — ${selectedIds.length} selected`}
          required
          hint="Select 1 person (100%) or tick multiple people to split this activity into individual tasks with separate submissions and % shares."
        >
          {selectedIds.length > 1 && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 8, padding: '7px 10px', borderRadius: 8, background: totalValid ? 'var(--theme-green-bg, #f0fdf4)' : 'var(--theme-red-bg, #fef2f2)', border: `1px solid ${totalValid ? 'rgba(16, 185, 129, 0.4)' : 'rgba(220, 38, 38, 0.35)'}`, fontSize: 13 }}>
              <span style={{ fontWeight: 700, color: totalValid ? 'var(--theme-green, #166534)' : 'var(--theme-red, #991b1b)' }}>
                Total share: {totalPct}% {totalValid ? '✓' : '(must equal 100%)'}
              </span>
              <button type="button" className="text-button" disabled={busy} onClick={() => setPcts(equalSplitPcts(selectedIds))}>
                Split equally
              </button>
            </div>
          )}
          <div style={{ maxHeight: 250, overflowY: 'auto', border: '1px solid var(--theme-line, #d7dee8)', borderRadius: 10, padding: 6, background: 'var(--theme-surface, #ffffff)', color: 'var(--theme-ink, #0f172a)', display: 'flex', flexDirection: 'column', gap: 4 }}>
            {candidates.map(person => {
              const key = String(person.id);
              const checked = selectedIds.includes(key);
              return (
                <div
                  key={person.id}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px', borderRadius: 8,
                    background: checked ? 'var(--theme-green-bg, #f0fdf4)' : 'transparent', border: checked ? '1px solid rgba(16, 185, 129, 0.4)' : '1px solid transparent',
                  }}
                >
                  <label style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, cursor: 'pointer', margin: 0 }}>
                    <input type="checkbox" disabled={busy} checked={checked} onChange={() => toggle(person.id)} />
                    <span style={{ fontSize: 13.5, color: 'var(--theme-ink, #0f172a)' }}>
                      <strong>{person.employee_number ? `${person.employee_number} · ` : ''}{person.name}</strong>
                      {person.designation && person.designation !== 'Self' && <small style={{ display: 'block', color: 'var(--theme-muted, #64748b)' }}>{person.designation}</small>}
                    </span>
                  </label>
                  {checked && selectedIds.length > 1 && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                      <input
                        type="number"
                        aria-label={`Percentage share for ${person.name}`}
                        min="0.01"
                        max="100"
                        step="0.01"
                        disabled={busy}
                        value={pcts[key] ?? ''}
                        onChange={e => updatePct(key, e.target.value)}
                        style={{ width: 78, padding: '4px 6px', fontSize: 13, textAlign: 'right', borderRadius: 6, border: '1px solid var(--theme-line, #cbd5e1)', background: 'var(--theme-raised, #ffffff)', color: 'var(--theme-ink, #0f172a)' }}
                      />
                      <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--theme-muted, #334155)' }}>%</span>
                    </div>
                  )}
                  {checked && selectedIds.length === 1 && (
                    <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--theme-green, #166534)' }}>100%</span>
                  )}
                </div>
              );
            })}
          </div>
        </Field>
        <div className="form-note">
          <Users size={17} />
          <span>
            {selectedIds.length > 1
              ? `Split across ${selectedIds.length} people (${totalPct}% total): each person receives their own individual task, submits their own work separately, and supervisor deductions can be applied individually without affecting others.`
              : 'Assign 100% to 1 person, keep it yourself, or tick multiple people to split the % into individual tasks.'}
          </span>
        </div>
      </div>
      <div className="modal-footer">
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" disabled={busy || !totalValid}>
          <Send size={16} />{selectedIds.length > 1 ? `Split across ${selectedIds.length} people` : 'Save activity owner'}
        </button>
      </div>
    </form>
  );
}
