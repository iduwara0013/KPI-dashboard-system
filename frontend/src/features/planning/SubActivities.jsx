import { useState } from 'react';
import { ChevronRight, Plus, Trash2 } from 'lucide-react';
import { Field, InfoDetails } from '../../components/ui.jsx';
import { randomUuid } from '../../services/randomId.js';
import './sub-activities.css';

const percent = value => value == null ? 'Not set' : `${Number((Number(value) * 100).toFixed(2))}%`;

export default function SubActivities({ activity, onChange, onRemove }) {
  const rows = activity.sub_activities || [];
  const [expanded, setExpanded] = useState(new Set());
  const total = rows.reduce((sum, row) => sum + Number(row.weight || 0), 0);
  function update(index, field, value) { onChange(rows.map((row, i) => i === index ? { ...row, [field]: value } : row)); }
  function add() {
    const code = `SUB-${randomUuid().slice(0, 8).toUpperCase()}`;
    setExpanded(previous => new Set(previous).add(code));
    onChange([...rows, { code, title: '', notes: '', weight: rows.length ? null : 1, due_date: activity.due_date || '' }]);
  }
  return <section className="plan-sub-activities" aria-label="Optional sub activities">
    <div className="activities-heading"><div><h4>Sub activities <span className="sub-activity-optional">Optional</span></h4><small>{rows.length ? `${percent(total)} allocated within this activity` : 'Add smaller steps when needed. You can publish without sub activities.'}</small></div><button type="button" className="text-button" disabled={rows.length >= 50} onClick={add}><Plus size={14} />Add sub activity</button></div>
    {rows.map((row, index) => <details className="plan-sub-activity" key={row.code} data-plan-level={row.code} open={expanded.has(row.code)} onToggle={event => {
      if (event.target !== event.currentTarget) return;
      const open = event.currentTarget.open;
      setExpanded(previous => { const next = new Set(previous); if (open) next.add(row.code); else next.delete(row.code); return next; });
    }}><summary className="plan-level-summary"><span><small>SUB ACTIVITY {String(index + 1).padStart(2, '0')}</small><strong>{row.title || 'New sub activity'}</strong></span><span className="plan-level-metrics"><span className="weight-pill">{percent(row.weight)}</span><ChevronRight size={17} /></span></summary><div className="plan-sub-activity-body">
      <div className="activity-editor-label"><span>{row.code}</span><button type="button" className="icon-button danger" aria-label={`Remove sub activity ${index + 1}`} onClick={() => onRemove({ label: row.title || row.code, action: () => onChange(rows.filter((_, i) => i !== index)) })}><Trash2 size={14} /></button></div>
      <Field label="Sub activity title" required><textarea rows={2} required maxLength={1000} value={row.title} placeholder="Describe one specific step or deliverable" onChange={event => update(index, 'title', event.target.value)} /></Field>
      <Field label="Sub activity instructions"><textarea rows={2} maxLength={1000} value={row.notes || ''} placeholder="What needs to be done and what evidence is needed?" onChange={event => update(index, 'notes', event.target.value)} /></Field>
      <div className="sub-activity-fields"><Field label="Weight within activity"><div className="percentage-input"><input type="number" min="0.01" max="100" step="0.01" value={row.weight == null ? '' : Number((row.weight * 100).toFixed(2))} onChange={event => update(index, 'weight', event.target.value === '' ? null : Math.round(Number(event.target.value) * 100) / 10000)} /><span>%</span></div></Field><Field label="Sub activity due date (optional)"><input type="date" max={activity.due_date || undefined} value={row.due_date || ''} onChange={event => update(index, 'due_date', event.target.value)} /></Field></div>
    </div></details>)}
  </section>;
}

export function PublishedSubActivities({ activity }) {
  if (!activity.sub_activities?.length) return null;
  return <InfoDetails title={`Sub activities (${activity.sub_activities.length})`}><div className="published-sub-activities">{activity.sub_activities.map(row => <div key={row.code}><div><strong>{row.title}</strong>{row.notes && <p>{row.notes}</p>}{row.due_date && <small>Due {row.due_date}</small>}</div><span>{percent(row.weight)}<small>of activity</small></span></div>)}</div></InfoDetails>;
}
