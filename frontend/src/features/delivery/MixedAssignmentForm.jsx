import { useState } from 'react';
import { LoaderCircle, Plus, Target, UserCheck, Users, X } from 'lucide-react';
import { request } from '../../services/api.js';
import { ErrorBox, Field } from '../../components/ui.jsx';
import { initialAssignmentDeadline, planAssignmentDeadline } from './assignmentDeadline.js';

const same = (a, b) => String(a) === String(b);
const pct = value => `${Number((Number(value) * 100).toFixed(2))}%`;

export default function MixedAssignmentForm({ kind, row, managers, employees, session, onClose, onSaved, apiBase = '/hof', planning = false }) {
  const isScorecard = kind === 'scorecard';
  const isKpa = kind === 'kpa';
  const kpi = kind === 'kpi';
  const record = isScorecard || isKpa ? null : (kpi ? row.delegation : row.assignment);
  const initialIds = record?.co_owner_ids?.length
    ? record.co_owner_ids.map(String)
    : record?.assignee_id ? [String(record.assignee_id)] : [];

  const [role, setRole] = useState('manager');
  const [inherit, setInherit] = useState(false);
  const [selectedIds, setSelectedIds] = useState(initialIds);
  const [overrideExisting, setOverrideExisting] = useState(false);
  const planDeadline = isScorecard || isKpa ? (row.due_date || '') : planAssignmentDeadline(kind, row);
  const [form, setForm] = useState({
    due_date: isScorecard || isKpa ? (row.due_date || '') : initialAssignmentDeadline(kind, row),
    instructions: record?.instructions || '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const deptManagers = managers.filter(person => same(person.department_id, row.department_id));
  const deptEmployees = employees.filter(person => same(person.department_id, row.department_id));
  const allEligible = [
    { id: session.id, name: session.name, employee_number: session.employee_number || '', designation: planning ? 'Plan owner' : 'My own work', _group: 'own' },
    ...deptManagers.map(p => ({ ...p, _group: 'manager' })),
    ...deptEmployees.map(p => ({ ...p, _group: 'employee' })),
  ];
  const eligibleList = role === 'own'
    ? allEligible.filter(p => p._group === 'own')
    : role === 'manager'
      ? deptManagers
      : deptEmployees;

  const findPerson = id => allEligible.find(p => same(p.id, id));
  const togglePerson = id => {
    const key = String(id);
    setSelectedIds(prev => prev.includes(key) ? prev.filter(x => x !== key) : [...prev, key]);
  };

  const reset = record && (!selectedIds.length || !same(record.assignee_id, selectedIds[0]) || row.source_changed || (kpi && !row.valid));

  async function submit(e) {
    e.preventDefault();
    if (!inherit && selectedIds.length === 0) {
      setError(new Error('Select at least one person (you can choose 1, 2, 3 or more co-owners).'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const numericIds = selectedIds.map(Number);
      if (isScorecard || isKpa) {
        const res = await request(`${apiBase}/kpa-assignments`, {
          method: 'POST',
          body: {
            plan_id: row.plan_id,
            ...(isScorecard ? { category: row.category } : { kpa_code: row.kpa_code }),
            source_revision: row.source_revision,
            assignee_ids: numericIds,
            due_date: form.due_date || null,
            instructions: form.instructions,
            override_existing: overrideExisting,
          },
        });
        await onSaved(res.message || 'Assignment saved.');
      } else {
        const res = await request(`${apiBase}/${kpi ? 'kpi-assignments' : 'assignments'}`, {
          method: 'POST',
          body: {
            plan_id: row.plan_id,
            ...(kpi ? { kpi_code: row.kpi_code } : { activity_code: row.activity_code, use_kpi_owner: inherit }),
            source_revision: row.source_revision,
            version: Number(record?.version || 0),
            ...(inherit ? { assignee_id: Number(row.delegation.assignee_id) } : { assignee_id: numericIds[0], assignee_ids: numericIds }),
            due_date: form.due_date || null,
            instructions: form.instructions,
          },
        });
        await onSaved(res.message || (kpi ? 'KPI ownership saved.' : 'Activity ownership saved.'));
      }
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
        <div className="hof-assignment-source">
          <small>
            {isScorecard ? 'BALANCED SCORECARD' : isKpa ? 'FULL KPA' : kpi ? 'FULL KPI' : 'INDIVIDUAL ACTIVITY'}
            {' · '}
            {isScorecard ? row.category : isKpa ? row.kpa_code : kpi ? row.kpi_code : row.activity_code}
            {' · '}
            {row.year}
          </small>
          <p>{isScorecard ? `${row.category} (${row.kpi_count} KPIs · ${row.activity_count} activities)` : isKpa ? row.kpa_title : `${row.kpa_title} → ${row.kpi_title}`}</p>
          <strong>{pct(row.personal_weight)} contribution to the HOF plan</strong>
        </div>

        {!kpi && !isScorecard && !isKpa && row.delegation && (
          <label className="mixed-inherit">
            <input type="checkbox" checked={inherit} onChange={e => setInherit(e.target.checked)} />
            Use the KPI’s delegated owner(s) for this activity
          </label>
        )}

        {!inherit && <>
          <div style={{ marginBottom: 10 }}>
            <small style={{ display: 'block', fontWeight: 700, color: '#334155', marginBottom: 6 }}>
              SELECTED OWNERS / CO-OWNERS ({selectedIds.length}) — select 1, 2, 3 or more people
            </small>
            {selectedIds.length === 0 ? (
              <div style={{ fontSize: 13, color: '#64748b', padding: '8px 10px', background: '#f8fafc', borderRadius: 8, border: '1px dashed #cbd5e1' }}>
                No one selected yet. Pick one or more people below.
              </div>
            ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {selectedIds.map(id => {
                  const p = findPerson(id);
                  return (
                    <span key={id} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 10px', borderRadius: 999, background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', fontSize: 12.5, fontWeight: 600 }}>
                      {p ? `${p.employee_number ? `${p.employee_number} · ` : ''}${p.name}` : `User #${id}`}
                      <button type="button" aria-label="Remove owner" onClick={() => togglePerson(id)} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', display: 'inline-flex', color: '#991b1b' }}>
                        <X size={13} />
                      </button>
                    </span>
                  );
                })}
              </div>
            )}
          </div>

          <div className="mixed-recipient-options" aria-label="Browse eligible people">
            {[['manager', `Managers (${deptManagers.length})`], ['employee', `Direct employees (${deptEmployees.length})`], ['own', planning ? 'Plan owner' : 'My own work']].map(([value, label]) => (
              <button type="button" key={value} className={role === value ? 'selected' : ''} onClick={() => setRole(value)}>
                {label}
              </button>
            ))}
          </div>

          <div style={{ maxHeight: 190, overflowY: 'auto', border: '1px solid #d7dee8', borderRadius: 10, padding: 6, background: '#fff', display: 'flex', flexDirection: 'column', gap: 4 }}>
            {!eligibleList.length ? (
              <div style={{ padding: 10, fontSize: 13, color: '#64748b' }}>
                No eligible {role === 'employee' ? 'employees' : 'reporting managers'} found in this department.
              </div>
            ) : eligibleList.map(person => {
              const checked = selectedIds.includes(String(person.id));
              return (
                <label
                  key={person.id}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 10, padding: '7px 10px', borderRadius: 8, cursor: 'pointer',
                    background: checked ? '#f0fdf4' : 'transparent', border: checked ? '1px solid #86efac' : '1px solid transparent',
                  }}
                >
                  <input type="checkbox" checked={checked} onChange={() => togglePerson(person.id)} />
                  <span style={{ flex: 1, fontSize: 13 }}>
                    <strong>{person.employee_number ? `${person.employee_number} · ` : ''}{person.name}</strong>
                    {person.designation && <small style={{ display: 'block', color: '#64748b' }}>{person.designation}</small>}
                  </span>
                  {!checked && <Plus size={14} style={{ color: '#64748b' }} />}
                </label>
              );
            })}
          </div>
        </>}

        {(isScorecard || isKpa) && (
          <label className="mixed-inherit" style={{ marginTop: 10 }}>
            <input type="checkbox" checked={overrideExisting} onChange={e => setOverrideExisting(e.target.checked)} />
            Also update activities that already have individual owner overrides
          </label>
        )}

        <Field
          label="Assignment deadline"
          hint={record ? 'Your saved deadline is shown. You can change it.' : planDeadline ? 'Filled from the plan deadline. You can change it.' : 'Optional deadline.'}
        >
          <input type="date" value={form.due_date} onChange={e => setForm({ ...form, due_date: e.target.value })} />
        </Field>
        <Field label="Instructions">
          <textarea rows={3} maxLength={1000} value={form.instructions} onChange={e => setForm({ ...form, instructions: e.target.value })} />
        </Field>

        <div className="form-note">
          <Users size={18} />
          <span>
            {selectedIds.length > 1
              ? `Shared among ${selectedIds.length} co-owners: everyone shares the same performance score and any co-owner can update or submit work. Counted once on the HOF plan (zero double-counting).`
              : 'You can assign to 1 person or select 2–3+ co-owners above to share the same responsibility and score.'}
          </span>
        </div>
        {(kpi || isScorecard || isKpa) && (
          <div className="form-note">
            <Target size={18} />
            <span>All KPIs and activities inside this {isScorecard ? 'Balanced Scorecard' : isKpa ? 'KPA' : 'KPI'} are assigned together to the selected owner(s).</span>
          </div>
        )}
        {reset && (
          <div className="hof-review-note">
            Changing primary ownership or confirming changed source details starts a new task cycle for affected inherited work. Previous history is preserved.
          </div>
        )}
      </div>
      <div className="modal-footer">
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" disabled={busy}>
          {busy ? <LoaderCircle className="spin" size={16} /> : <UserCheck size={16} />}
          {selectedIds.length > 1 ? `Share with ${selectedIds.length} co-owners` : `Save ${isScorecard ? 'Scorecard' : isKpa ? 'KPA' : kpi ? 'KPI' : 'activity'} assignment`}
        </button>
      </div>
    </form>
  );
}
