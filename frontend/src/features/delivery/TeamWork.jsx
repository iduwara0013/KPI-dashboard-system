import { useMemo, useState } from 'react';
import { CheckCircle2, ChevronRight, Eye, FileDown, FolderOpen, MinusCircle, SlidersHorizontal, Users } from 'lucide-react';
import { Avatar, Badge, Empty } from '../../components/ui.jsx';
import { TaskBadge } from './DeliveryUi.jsx';
import { same } from './deliveryFormat.js';
import './team-work.css';

function perspectiveTone(category) {
  const value = String(category || '').toLowerCase();
  if (value.includes('financ')) return 'finance';
  if (value.includes('custom') || value.includes('stake')) return 'customer';
  if (value.includes('internal') || value.includes('process') || value.includes('operat')) return 'internal';
  if (value.includes('learn') || value.includes('growth') || value.includes('people')) return 'learning';
  return 'default';
}

function scoreBand(score) {
  if (score === null || score === undefined) return '';
  const n = Number(score);
  if (n >= 80) return 'score-emerald';
  if (n >= 50) return 'score-blue';
  if (n >= 25) return 'score-amber';
  return 'score-crimson';
}

function PersonWork({ group, liveScore, person, department, initiallyOpen, onHistory, onScorecard, onReview, onSetScore, onDeduct, onSourceDocs }) {
  const [open, setOpen] = useState(initiallyOpen);
  const [perspective, setPerspective] = useState('all');
  const [openKpas, setOpenKpas] = useState(() => new Set());

  const kpaGroups = useMemo(() => {
    const map = new Map();
    for (const task of group.tasks) {
      const parent = task.parent || {};
      const key = `${parent.plan_id || 0}:${parent.kpa_code || parent.kpa_title || 'general'}`;
      if (!map.has(key)) {
        map.set(key, {
          key,
          parent,
          category: String(parent.kpa_category || '').trim() || 'General',
          kpa_title: parent.kpa_title || parent.activity || 'Responsibilities',
          tasks: [],
        });
      }
      map.get(key).tasks.push(task);
    }
    return [...map.values()].map(kpa => {
      const approved = kpa.tasks.filter(t => t.parent.valid && t.assignee_eligible && Number(t.confirmed_progress || 0) >= 100).length;
      const submitted = kpa.tasks.filter(t => t.status === 'submitted').length;
      const weightSum = kpa.tasks.reduce((sum, t) => sum + Number(t.parent?.personal_weight || 0) * Number(t.weight || 1), 0);
      const progress = weightSum > 0
        ? kpa.tasks.reduce((sum, t) => sum + Number(t.parent?.personal_weight || 0) * Number(t.weight || 1) * Number(t.confirmed_progress || 0), 0) / weightSum
        : kpa.tasks.reduce((sum, t) => sum + Number(t.confirmed_progress || 0), 0) / Math.max(1, kpa.tasks.length);
      return { ...kpa, approved, submitted, progress: Number(progress.toFixed(1)) };
    });
  }, [group.tasks]);

  const perspectives = useMemo(() => {
    const counts = new Map();
    for (const kpa of kpaGroups) {
      if (!counts.has(kpa.category)) counts.set(kpa.category, { label: kpa.category, tasks: 0 });
      counts.get(kpa.category).tasks += kpa.tasks.length;
    }
    return [...counts.values()];
  }, [kpaGroups]);

  const activeFilter = perspective !== 'all' && !perspectives.some(p => p.label === perspective) ? 'all' : perspective;
  const visibleKpas = activeFilter === 'all' ? kpaGroups : kpaGroups.filter(k => k.category === activeFilter);

  const approved = group.tasks.filter(task => task.parent.valid && task.assignee_eligible && Number(task.confirmed_progress) >= 100).length;
  const pendingReviews = group.tasks.filter(task => task.can_review).length;

  function toggleKpa(key) {
    setOpenKpas(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  const band = scoreBand(liveScore);
  const clampedScore = liveScore !== null && liveScore !== undefined ? Math.min(100, Math.max(0, Number(liveScore))) : null;

  return (
    <details className={`team-person-work ${band}`} open={open} onToggle={event => { if (event.target === event.currentTarget) setOpen(event.currentTarget.open); }}>
      <summary>
        <Avatar name={person(group.id)} src={group.record?.avatar_url} />
        <div className="team-person-name">
          <h3>{person(group.id)}</h3>
          <small>
            {group.record?.employee_number ? `EPF ${group.record.employee_number}` : 'Team member'}
            {group.record?.designation ? ` · ${group.record.designation}` : ''}
          </small>
        </div>
        <div className="team-person-summary-metrics">
          {clampedScore !== null && (
            <div className="team-person-score-box">
              <div className="team-person-score-head">
                <small>Live score</small>
                <strong>{clampedScore.toFixed(2)}%</strong>
              </div>
              <div className="team-person-score-track">
                <i style={{ width: `${clampedScore}%` }} />
              </div>
            </div>
          )}
          <div className="team-person-count">
            <strong>{group.tasks.length} tasks</strong>
            <small>
              {approved} at 100% · {group.tasks.length - approved} open
              {pendingReviews > 0 && <span className="team-pending-flag"> · {pendingReviews} awaiting review</span>}
            </small>
          </div>
        </div>
        <ChevronRight size={20} />
      </summary>
      <div className="team-person-sources">
        <div className="team-person-toolbar">
          {perspectives.length > 1 ? (
            <div className="team-perspective-tabs">
              <button type="button" className={`team-persp-tab ${activeFilter === 'all' ? 'is-active' : ''}`} onClick={() => setPerspective('all')}>
                All <small>({kpaGroups.length} KPAs · {group.tasks.length})</small>
              </button>
              {perspectives.map(p => (
                <button key={p.label} type="button" className={`team-persp-tab ${activeFilter === p.label ? 'is-active' : ''}`} onClick={() => setPerspective(p.label)}>
                  {p.label} <small>({p.tasks})</small>
                </button>
              ))}
            </div>
          ) : <span />}
          <div className="team-toolbar-actions">
            <button type="button" className="text-button" onClick={() => setOpenKpas(new Set(visibleKpas.map(k => k.key)))}>Expand KPAs</button>
            <button type="button" className="text-button" onClick={() => setOpenKpas(new Set())}>Collapse</button>
            {onScorecard && (
              <button type="button" className="btn btn-secondary btn-small" onClick={() => onScorecard({ id: group.id, name: person(group.id) })}>
                <FileDown size={14} />Scorecard PDF
              </button>
            )}
          </div>
        </div>

        {visibleKpas.map(kpa => {
          const isKpaOpen = openKpas.has(kpa.key) || visibleKpas.length <= 2;
          const tone = perspectiveTone(kpa.category);
          return (
            <section className={`team-kpa-card team-kpa-card--${tone} ${isKpaOpen ? 'is-open' : ''}`} key={kpa.key}>
              <button type="button" className="team-kpa-header" aria-expanded={isKpaOpen} onClick={() => toggleKpa(kpa.key)}>
                <div className="team-kpa-left">
                  <span className="team-kpa-chevron" aria-hidden="true"><ChevronRight size={15} /></span>
                  <div>
                    <div className="team-kpa-meta">
                      <span className="team-kpa-pill">{kpa.category}</span>
                      <span>{department(kpa.parent.department_id)}</span>
                      {kpa.parent.year && <><span>·</span><span>{kpa.parent.year}</span></>}
                    </div>
                    <strong className="team-kpa-title">{kpa.kpa_title}</strong>
                    <div className="team-kpa-sub">
                      <span>{kpa.tasks.length} task{kpa.tasks.length === 1 ? '' : 's'}</span>
                      <span>· {kpa.approved}/{kpa.tasks.length} at 100%</span>
                      {kpa.submitted > 0 && <span className="team-pending-flag">· {kpa.submitted} awaiting review</span>}
                    </div>
                  </div>
                </div>
                <div className="team-kpa-progress">
                  <strong>{kpa.progress}%</strong>
                  <div className="team-kpa-bar"><i style={{ width: `${Math.min(100, Math.max(0, kpa.progress))}%` }} /></div>
                </div>
              </button>

              {isKpaOpen && (
                <div className="team-kpa-body">
                  {kpa.tasks.map(task => {
                    const isOp = task.parent?.execution_mode === 'operational';
                    const confirmed = task.parent.valid && task.assignee_eligible ? Number(task.confirmed_progress || 0) : 0;
                    const canDeductNow = Boolean(onDeduct && task.can_deduct && (isOp || confirmed > 0));
                    return (
                      <article className="team-work-item" key={task.id}>
                        <div className="team-work-copy">
                          <button type="button" className="text-button" onClick={() => onHistory(task)}>{task.title}</button>
                          <div className="team-work-badges">
                            <Badge tone={isOp ? 'mint' : 'neutral'}>{isOp ? `Operational / SLA${task.parent?.sla_hours ? ` · ${task.parent.sla_hours}h` : ''}` : 'Delivery'}</Badge>
                            <TaskBadge task={task} />
                            {(!task.parent.valid || !task.assignee_eligible) && <Badge tone="draft">Review needed</Badge>}
                          </div>
                        </div>
                        <div className="team-work-value">
                          <strong>{Number(task.reported_progress || 0)}%</strong>
                          <small>reported</small>
                        </div>
                        <div className="team-work-value team-work-approved">
                          <strong>{confirmed}%</strong>
                          <small>marks</small>
                        </div>
                        <div className="team-work-item-actions">
                          {task.can_review && onReview && (
                            <button type="button" className="btn btn-primary btn-small" onClick={() => onReview(task)}>
                              <CheckCircle2 size={14} />Give marks
                            </button>
                          )}
                          {task.can_deduct && onSetScore && (
                            <button type="button" className="btn btn-secondary btn-small" onClick={() => onSetScore(task)}>
                              <SlidersHorizontal size={14} />Update %
                            </button>
                          )}
                          {canDeductNow && (
                            <button type="button" className="btn btn-secondary btn-small team-deduct-btn" onClick={() => onDeduct(task)}>
                              <MinusCircle size={14} />Deduct %
                            </button>
                          )}
                          {onSourceDocs && (
                            <button type="button" className="icon-button" title="Source documents" aria-label={`Source documents for ${task.title}`} onClick={() => onSourceDocs(task)}>
                              <FolderOpen size={17} />
                            </button>
                          )}
                          <button type="button" className="icon-button" title="Evidence & review history" aria-label={`Review history for ${task.title}`} onClick={() => onHistory(task)}>
                            <Eye size={17} />
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </details>
  );
}

export default function TeamWork({ tasks, allTasks = tasks, people, supervisedScores = {}, initialOwner = 'all', person, department, query, onHistory, onScorecard, onReview, onSetScore, onDeduct, onSourceDocs }) {
  const [owner, setOwner] = useState(initialOwner ? String(initialOwner) : 'all');
  const [sortBy, setSortBy] = useState('name_asc');
  const groups = new Map();
  for (const task of tasks) {
    const id = String(task.assignee_id);
    if (!groups.has(id)) groups.set(id, { id, record: people.find(row => same(row.id, id)), tasks: [] });
    groups.get(id).tasks.push(task);
  }
  const owners = [...new Set(allTasks.map(task => String(task.assignee_id)))].sort((a, b) => person(a).localeCompare(person(b)));
  const selected = owners.includes(owner) ? owner : 'all';
  const sorted = [...groups.values()].sort((a, b) => {
    const sa = supervisedScores[a.id] ?? -1;
    const sb = supervisedScores[b.id] ?? -1;
    if (sortBy === 'score_desc') return (Number(sb) - Number(sa)) || person(a.id).localeCompare(person(b.id));
    if (sortBy === 'score_asc') return (Number(sa) - Number(sb)) || person(a.id).localeCompare(person(b.id));
    if (sortBy === 'tasks_desc') return (b.tasks.length - a.tasks.length) || person(a.id).localeCompare(person(b.id));
    return person(a.id).localeCompare(person(b.id));
  });
  const visible = sorted.filter(group => selected === 'all' || group.id === selected);

  return (
    <section className="team-work">
      <div className="team-work-heading">
        <div>
          <h2>Team members &amp; progress <span className="count-label">{visible.length} people · {visible.reduce((sum, group) => sum + group.tasks.length, 0)} tasks</span></h2>
          <small className="team-work-heading-sub">Inspect what each team member has done, review submissions to give marks, or deduct marks directly (each person’s score stays independent).</small>
        </div>
        <div className="team-work-controls">
          <select className="team-work-select" aria-label="Team work owner" value={selected} onChange={event => setOwner(event.target.value)}>
            <option value="all">All team members ({owners.length})</option>
            {owners.map(id => <option key={id} value={id}>{person(id)}</option>)}
          </select>
          <select className="team-work-select" aria-label="Sort team members" value={sortBy} onChange={event => setSortBy(event.target.value)}>
            <option value="name_asc">Name (A–Z)</option>
            <option value="score_desc">Highest score</option>
            <option value="score_asc">Lowest score</option>
            <option value="tasks_desc">Most tasks</option>
          </select>
        </div>
      </div>
      {!visible.length ? (
        <section className="panel"><Empty icon={Users} title="No matching team work" text="Published tasks of people reporting under you will appear here." /></section>
      ) : (
        visible.map(group => (
          <PersonWork
            key={`${selected}:${Boolean(query)}:${group.id}`}
            group={group}
            liveScore={supervisedScores[group.id]}
            person={person}
            department={department}
            initiallyOpen={selected !== 'all' || Boolean(query) || visible.length === 1}
            onHistory={onHistory}
            onScorecard={onScorecard}
            onReview={onReview}
            onSetScore={onSetScore}
            onDeduct={onDeduct}
            onSourceDocs={onSourceDocs}
          />
        ))
      )}
    </section>
  );
}
