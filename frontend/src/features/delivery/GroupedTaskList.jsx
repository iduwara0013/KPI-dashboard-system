import { useMemo, useState } from 'react';
import { ChevronRight, FolderTree } from 'lucide-react';
import TaskCard from './TaskCard.jsx';
import { TaskBadge } from './DeliveryUi.jsx';
import './grouped-tasks.css';

function perspectiveTone(category) {
  const value = String(category || '').toLowerCase();
  if (value.includes('financ')) return 'finance';
  if (value.includes('custom') || value.includes('stake')) return 'customer';
  if (value.includes('internal') || value.includes('process') || value.includes('operat')) return 'internal';
  if (value.includes('learn') || value.includes('growth') || value.includes('people')) return 'learning';
  return 'default';
}

export default function GroupedTaskList({ tasks, ownedPlanKpis = [], reviewing, person, department, submissionsFor, onTaskAction, searchQuery = '' }) {
  const [perspective, setPerspective] = useState('all');
  const [openGroups, setOpenGroups] = useState(() => new Set());
  const [openTasks, setOpenTasks] = useState(() => new Set());
  const [userToggled, setUserToggled] = useState(false);

  const categoryLookup = useMemo(() => {
    const map = new Map();
    for (const kpi of ownedPlanKpis) {
      if (kpi.category) {
        map.set(`${kpi.plan_id}:${kpi.kpa_code}`, String(kpi.category).trim());
        map.set(`${kpi.plan_id}:${kpi.kpa_title}`, String(kpi.category).trim());
      }
    }
    return map;
  }, [ownedPlanKpis]);

  const groups = useMemo(() => {
    const map = new Map();
    for (const task of tasks) {
      const parent = task.parent || {};
      const key = `${parent.plan_id || 0}:${parent.kpa_code || parent.kpa_title || 'general'}`;
      if (!map.has(key)) {
        const resolvedCategory = String(
          parent.kpa_category
          || categoryLookup.get(`${parent.plan_id}:${parent.kpa_code}`)
          || categoryLookup.get(`${parent.plan_id}:${parent.kpa_title}`)
          || ''
        ).trim() || 'General';
        map.set(key, {
          key,
          plan_id: parent.plan_id,
          kpa_code: parent.kpa_code || '',
          kpa_title: parent.kpa_title || parent.activity || 'General responsibilities',
          category: resolvedCategory,
          department_id: parent.department_id,
          year: parent.year,
          tasks: [],
        });
      }
      map.get(key).tasks.push(task);
    }
    return [...map.values()].map(group => {
      const approvedCount = group.tasks.filter(t => Number(t.confirmed_progress || 0) >= 100).length;
      const submittedCount = group.tasks.filter(t => t.status === 'submitted').length;
      const needsChangesCount = group.tasks.filter(t => t.status === 'needs_changes').length;
      const weightSum = group.tasks.reduce((sum, t) => sum + Number(t.parent?.personal_weight || 0) * Number(t.weight || 1), 0);
      const avgProgress = weightSum > 0
        ? group.tasks.reduce((sum, t) => sum + Number(t.parent?.personal_weight || 0) * Number(t.weight || 1) * Number(t.confirmed_progress || 0), 0) / weightSum
        : group.tasks.reduce((sum, t) => sum + Number(t.confirmed_progress || 0), 0) / Math.max(1, group.tasks.length);
      return {
        ...group,
        approvedCount,
        submittedCount,
        needsChangesCount,
        progress: Number(avgProgress.toFixed(1)),
      };
    });
  }, [tasks, categoryLookup]);

  const perspectives = useMemo(() => {
    const counts = new Map();
    for (const group of groups) {
      const label = group.category;
      if (!counts.has(label)) counts.set(label, { label, tasks: 0, groups: 0 });
      const entry = counts.get(label);
      entry.tasks += group.tasks.length;
      entry.groups += 1;
    }
    return [...counts.values()];
  }, [groups]);

  const activePerspective = perspective !== 'all' && !perspectives.some(p => p.label === perspective) ? 'all' : perspective;
  const visibleGroups = activePerspective === 'all'
    ? groups
    : groups.filter(g => g.category === activePerspective);

  const hasSearch = Boolean(searchQuery.trim());
  const autoOpenSmall = !userToggled && visibleGroups.length <= 2;

  function isGroupOpen(key) {
    if (hasSearch) return true;
    if (autoOpenSmall) return true;
    return openGroups.has(key);
  }

  function toggleGroup(key) {
    setUserToggled(true);
    setOpenGroups(prev => {
      const next = new Set(autoOpenSmall ? visibleGroups.map(g => g.key) : prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function toggleTask(taskId) {
    setOpenTasks(prev => {
      const next = new Set(prev);
      if (next.has(taskId)) next.delete(taskId);
      else next.add(taskId);
      return next;
    });
  }

  function expandAll() {
    setUserToggled(true);
    setOpenGroups(new Set(visibleGroups.map(g => g.key)));
    setOpenTasks(new Set(visibleGroups.flatMap(g => g.tasks.map(t => t.id))));
  }

  function collapseAll() {
    setUserToggled(true);
    setOpenGroups(new Set());
    setOpenTasks(new Set());
  }

  return (
    <>
      <div className="task-groups-controls">
        {perspectives.length > 1 ? (
          <div className="task-groups-tabs" role="tablist" aria-label="Filter tasks by perspective">
            <button
              type="button"
              role="tab"
              aria-selected={activePerspective === 'all'}
              className={`task-groups-tab ${activePerspective === 'all' ? 'is-active' : ''}`}
              onClick={() => setPerspective('all')}
            >
              All <small>({groups.length} KPAs · {tasks.length})</small>
            </button>
            {perspectives.map(p => (
              <button
                key={p.label}
                type="button"
                role="tab"
                aria-selected={activePerspective === p.label}
                className={`task-groups-tab ${activePerspective === p.label ? 'is-active' : ''}`}
                onClick={() => setPerspective(p.label)}
              >
                {p.label} <small>({p.tasks})</small>
              </button>
            ))}
          </div>
        ) : (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: 'var(--theme-muted, #64748b)' }}>
            <FolderTree size={15} />
            Grouped into <strong>{visibleGroups.length}</strong> KPA{visibleGroups.length === 1 ? '' : 's'}
          </span>
        )}
        <div className="task-groups-actions">
          <button type="button" className="text-button" disabled={hasSearch} onClick={expandAll}>Expand all</button>
          <button type="button" className="text-button" disabled={hasSearch} onClick={collapseAll}>Collapse all</button>
        </div>
      </div>

      <div className="task-groups-list">
        {visibleGroups.map(group => {
          const open = isGroupOpen(group.key);
          const tone = perspectiveTone(group.category);
          return (
            <section className={`task-group-card task-group-card--${tone} ${open ? 'is-open' : ''}`} key={group.key}>
              <button
                type="button"
                className="task-group-header"
                aria-expanded={open}
                onClick={() => toggleGroup(group.key)}
              >
                <div className="task-group-left">
                  <span className="task-group-chevron" aria-hidden="true">
                    <ChevronRight size={16} />
                  </span>
                  <div>
                    <div className="task-group-meta">
                      <span className="task-group-pill">{group.category}</span>
                      {group.year && <><span>·</span><span>{group.year}</span></>}
                    </div>
                    <h3 className="task-group-title">{group.kpa_title}</h3>
                    <div className="task-group-sub">
                      <span className="task-group-status-chip">
                        {group.tasks.length} task{group.tasks.length === 1 ? '' : 's'}
                      </span>
                      <span className={`task-group-status-chip ${group.approvedCount === group.tasks.length ? 'task-group-status-chip--done' : ''}`}>
                        {group.approvedCount}/{group.tasks.length} approved
                      </span>
                      {group.submittedCount > 0 && (
                        <span className="task-group-status-chip task-group-status-chip--warn">
                          {group.submittedCount} awaiting review
                        </span>
                      )}
                      {group.needsChangesCount > 0 && (
                        <span className="task-group-status-chip task-group-status-chip--warn">
                          {group.needsChangesCount} changes requested
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="task-group-right">
                  <div className="task-group-progress">
                    <strong>{group.progress}%</strong>
                    <div className="task-group-bar">
                      <i style={{ width: `${Math.min(100, Math.max(0, group.progress))}%` }} />
                    </div>
                  </div>
                </div>
              </button>

              {open && (
                <div className="task-group-body">
                  {group.tasks.map(task => {
                    const taskOpen = openTasks.has(task.id);
                    const confirmed = Number(Number(task.confirmed_progress || 0).toFixed(1));
                    const reported = Number(Number(task.reported_progress || 0).toFixed(1));
                    const due = task.timeliness?.due_date || task.due_date || task.parent?.due_date;
                    return (
                      <div className={`task-item-accordion ${taskOpen ? 'is-open' : ''}`} key={task.id}>
                        <button
                          type="button"
                          className="task-item-summary"
                          aria-expanded={taskOpen}
                          onClick={() => toggleTask(task.id)}
                        >
                          <div className="task-item-summary-left">
                            <span className="task-item-chevron" aria-hidden="true">
                              <ChevronRight size={14} />
                            </span>
                            <div className="task-item-title-wrap">
                              <div className="task-item-topline">
                                <span className="task-item-id">
                                  {task.parent?.execution_mode === 'operational' ? `OPERATIONAL #${task.id}` : `TASK #${task.id}`}
                                </span>
                                <TaskBadge task={task} />
                                {reviewing && <span className="task-item-id">· {person(task.assignee_id)}</span>}
                                {due && <span className="task-item-id">· Due {due.slice(0, 10)}</span>}
                              </div>
                              <div className="task-item-title">{task.title}</div>
                            </div>
                          </div>
                          <div className="task-item-summary-right">
                            {reported > 0 && confirmed < 100 && (
                              <span className="task-item-id">Reported {reported}%</span>
                            )}
                            <span className={`task-item-pct ${confirmed >= 100 ? 'is-done' : ''}`}>
                              {confirmed}% confirmed
                            </span>
                          </div>
                        </button>
                        {taskOpen && (
                          <div className="task-item-body">
                            <TaskCard
                              task={task}
                              reviewing={reviewing}
                              person={person}
                              department={department}
                              submissions={submissionsFor(task)}
                              onAction={kind => onTaskAction(kind, task)}
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </>
  );
}
