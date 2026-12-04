import { useEffect, useId, useRef, useState } from 'react';
import { Network, Maximize2, Minimize2, LocateFixed, Minus, Plus, RotateCcw, GripVertical, WandSparkles, ChevronRight, Users, Link2, UserCheck, MousePointer2, Save, X } from 'lucide-react';
import { request } from '../../services/api.js';
import { Avatar, Empty, ErrorBox } from '../../components/ui.jsx';
import './organization-chart.css';
import { reportingLayout, reportingConnector, safePosition } from './reportingLayout.js';

const same = (a, b) => String(a) === String(b);
export const reportingRoles = { hof: 'Head of function', manager: 'Manager / Deputy Manager / Supervisor', employee: 'Employee' };

export default function OrganizationChart() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [department, setDepartment] = useState('');
  const [selected, setSelected] = useState(null);
  async function load() {
    try {
      const result = await request('/organization-chart');
      setData(result);
      setDepartment(previous => previous || String(result.departments[0]?.id || ''));
      setError(null);
    } catch (err) {
      setError(err);
    }
  }
  useEffect(() => { load(); }, []);
  const people = (data?.people || []).filter(person => same(person.department_id, department));
  const links = (data?.links || []).filter(link => same(link.department_id, department));
  const person = people.find(item => same(item.id, selected));
  return <section className="panel org-chart">
    <div className="panel-heading"><div><h2><Network size={19} /> Reporting connections</h2><p>Select a person to view their reporting details.</p></div></div>
    <ErrorBox error={error} />
    {error ? <button className="btn btn-secondary" onClick={load}>Retry</button> : !data ? <p className="org-loading">Loading reporting structure…</p> :
      !people.length ? <Empty icon={Network} title="Your reporting structure will appear here" text="An administrator can connect people using department responsibilities and reporting managers." /> : <>
        <div className="org-toolbar"><label>Department<select aria-label="Chart department" value={department} onChange={event => {
          setDepartment(event.target.value);
          setSelected(null);
        }}>{data.departments.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <span className="org-scope-stats"><span><Users size={15} /><strong>{people.length}</strong> people</span><span><Link2 size={15} /><strong>{links.length}</strong> reporting links</span></span>
        </div>
        <ReportingGraph key={department} people={people} links={links} selected={selected} onSelect={setSelected} />
        {person && <div className="org-details"><Avatar name={person.name} src={person.avatar_url} /><div>
          <span className="org-profile-label">SELECTED TEAM MEMBER</span><strong>{person.name}</strong><p>{person.designation} · {reportingRoles[person.responsibility]}</p>
          <small><UserCheck size={14} /> Reports to: {links.filter(link => same(link.user_id, person.id)).map(link => people.find(item => same(item.id, link.manager_id))?.name).filter(Boolean).join(', ') || 'No reporting manager configured'}</small>
        </div></div>}
        {!person && <div className="org-selection-hint"><MousePointer2 size={17} /><span>Select a person to view their designation and reporting manager.</span></div>}

      </>}
  </section>;
}

export function ReportingGraph({
  people,
  links,
  selected,
  onSelect,
  showUnassigned = false,
  editableLayout = false,
  layoutKey = '',
  onAssignManager = null,
  canAssignManager = null,
  connectMode = false,
  onConnectModeChange = null,
  connectSourceId = null,
  onConnectSourceChange = null,
  dirty = false,
  pendingCount = 0,
  saving = false,
  onSave = null,
  onDiscard = null,
}) {
  const [zoom, setZoom] = useState(1);
  const graph = useRef(null), fullscreenButton = useRef(null);
  const [fullscreen, setFullscreen] = useState(false);
  useEffect(() => {
    function sync() {
      const active = (document.fullscreenElement || document.webkitFullscreenElement) === graph.current;
      setFullscreen(active);
      if (!active && graph.current?.contains(document.activeElement)) fullscreenButton.current?.focus();
    }
    document.addEventListener('fullscreenchange', sync);
    document.addEventListener('webkitfullscreenchange', sync);
    return () => {
      document.removeEventListener('fullscreenchange', sync);
      document.removeEventListener('webkitfullscreenchange', sync);
    };
  }, []);
  const [collapsed, setCollapsed] = useState(new Set());
  const canvas = useRef(null);
  const [canvasWidth, setCanvasWidth] = useState(900);
  useEffect(() => {
    if (!canvas.current) return;
    const observer = new ResizeObserver(([entry]) => setCanvasWidth(entry.contentRect.width));
    observer.observe(canvas.current);
    return () => observer.disconnect();
  }, []);
  const storageKey = `cpstl:reporting-layout:top-down:v2:${layoutKey}`;
  const [manual, setManual] = useState(() => {
    if (!editableLayout || !layoutKey) return {};
    try {
      const stored = JSON.parse(localStorage.getItem(storageKey) || '{}');
      return Object.fromEntries(Object.entries(stored).filter(([, point]) => safePosition(point)));
    } catch { return {}; }
  });
  const [heights, setHeights] = useState({});
  const [layoutMessage, setLayoutMessage] = useState('');
  const [dragging, setDragging] = useState(null);
  const [dropHoverId, setDropHoverId] = useState(null);
  const drag = useRef(null), frame = useRef(null);
  const markerId = `reporting-arrow-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const { positions, width, height } = reportingLayout(people, links, collapsed, canvasWidth, heights, manual, showUnassigned);
  const visibleIds = Object.keys(positions).sort().join(',');
  useEffect(() => {
    const nodes = [...(canvas.current?.querySelectorAll('[data-person-id]') || [])];
    const observer = new ResizeObserver(entries => {
      setHeights(previous => {
        const next = { ...previous }; let changed = false;
        for (const entry of entries) {
          const id = entry.target.dataset.personId, measured = entry.target.offsetHeight;
          if (measured && next[id] !== measured) { next[id] = measured; changed = true; }
        }
        return changed ? next : previous;
      });
    });
    for (const node of nodes) observer.observe(node);
    return () => observer.disconnect();
  }, [visibleIds]);
  useEffect(() => () => { if (frame.current) cancelAnimationFrame(frame.current); }, []);

  function persist(next, customMessage) {
    const ids = new Set(people.map(person => String(person.id)));
    try {
      localStorage.setItem(storageKey, JSON.stringify(Object.fromEntries(Object.entries(next).filter(([id]) => ids.has(id)))));
      setLayoutMessage(customMessage || 'Layout saved in this browser');
    } catch { setLayoutMessage(customMessage || 'Layout changed for this visit; browser storage is unavailable'); }
  }

  function clearManualFor(personId, message) {
    const key = String(personId);
    setManual(previous => {
      if (!Object.hasOwn(previous, key)) {
        if (message) setLayoutMessage(message);
        return previous;
      }
      const next = { ...previous };
      delete next[key];
      persist(next, message);
      return next;
    });
  }

  function findDropTarget(clientX, clientY, draggedId) {
    if (!onAssignManager || !canvas.current) return null;
    const nodes = [...canvas.current.querySelectorAll('[data-person-id]')];
    for (const node of nodes) {
      const targetId = node.dataset.personId;
      if (!targetId || same(targetId, draggedId)) continue;
      const rect = node.getBoundingClientRect();
      if (clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom) {
        return targetId;
      }
    }
    return null;
  }

  function movePoint(event) {
    const current = drag.current;
    if (!current || event.pointerId !== current.pointerId) return;
    event.preventDefault();
    current.next = safePosition({ x: current.start.x + (event.clientX - current.clientX + canvas.current.scrollLeft - current.scrollLeft) / current.zoom,
      y: current.start.y + (event.clientY - current.clientY + canvas.current.scrollTop - current.scrollTop) / current.zoom });
    const hovered = findDropTarget(event.clientX, event.clientY, current.id);
    if (hovered !== current.dropTargetId) {
      current.dropTargetId = hovered;
      setDropHoverId(hovered);
    }
    if (!frame.current) frame.current = requestAnimationFrame(() => {
      frame.current = null;
      if (drag.current) {
        const { id, next } = drag.current;
        setManual(previous => ({ ...previous, [id]: next }));
      }
    });
  }
  function startDrag(event, id) {
    if (event.button !== 0 || drag.current) return;
    event.preventDefault(); event.stopPropagation();
    event.currentTarget.focus();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { id, pointerId: event.pointerId, start: positions[id], next: positions[id], before: manual[id], clientX: event.clientX, clientY: event.clientY,
      scrollLeft: canvas.current.scrollLeft, scrollTop: canvas.current.scrollTop, zoom, dropTargetId: null };
    setDragging(id);
    setDropHoverId(null);
  }
  function finishDrag(event, cancel = false) {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    if (!cancel) movePoint(event);
    if (frame.current) { cancelAnimationFrame(frame.current); frame.current = null; }
    const targetId = !cancel ? current.dropTargetId : null;
    const next = { ...manual };
    let handledAssignment = false;
    let customMsg = '';

    if (targetId && onAssignManager) {
      const check = canAssignManager ? canAssignManager(Number(current.id), Number(targetId)) : { ok: true };
      if (check.ok || check.already) {
        const res = onAssignManager(Number(current.id), Number(targetId), { additive: event.shiftKey });
        if (res?.ok) {
          handledAssignment = true;
          delete next[current.id];
          customMsg = res.message || 'Supervisor assigned — click Save changes to apply';
        } else {
          if (current.before) next[current.id] = current.before; else delete next[current.id];
          customMsg = res?.message || 'Could not assign supervisor';
        }
      } else {
        if (current.before) next[current.id] = current.before; else delete next[current.id];
        customMsg = check.reason || 'This person cannot be assigned as a supervisor';
      }
    } else if (cancel) {
      if (current.before) next[current.id] = current.before; else delete next[current.id];
    } else {
      next[current.id] = current.next;
    }

    drag.current = null; setDragging(null); setDropHoverId(null); setManual(next);
    if (!cancel && (handledAssignment || !targetId)) persist(next, customMsg);
    else if (customMsg) setLayoutMessage(customMsg);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }
  function moveWithKeyboard(event, id) {
    const steps = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (!steps[event.key]) return;
    event.preventDefault(); event.stopPropagation();
    const step = event.shiftKey ? 100 : 20, [x, y] = steps[event.key];
    const next = { ...manual, [id]: safePosition({ x: positions[id].x + x * step, y: positions[id].y + y * step }) };
    setManual(next); persist(next);
  }
  function arrange() {
    setManual({}); setCollapsed(new Set());
    try { localStorage.removeItem(storageKey); } catch { /* The chart can still be arranged for this visit. */ }
    setLayoutMessage('Automatic layout restored');
  }
  const selectedX = positions[selected]?.x, selectedY = positions[selected]?.y;
  useEffect(() => {
    if (selected == null || drag.current) return;
    const node = [...(canvas.current?.querySelectorAll('[data-person-id]') || [])].find(node => same(node.dataset.personId, selected));
    node?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [selected, selectedX, selectedY]);

  async function toggleFullscreen() {
    try {
      const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
      if (fsEl === graph.current) {
        if (document.exitFullscreen) await document.exitFullscreen();
        else if (document.webkitExitFullscreen) await document.webkitExitFullscreen();
      } else if (graph.current?.requestFullscreen) {
        await graph.current.requestFullscreen();
      } else if (graph.current?.webkitRequestFullscreen) {
        await graph.current.webkitRequestFullscreen();
      } else {
        setLayoutMessage('Fullscreen mode is not supported in this browser.');
      }
    } catch { setLayoutMessage('Fullscreen could not open. Please try again in your browser.'); }
  }
  function graphKeyboard(event) {
    if (event.key === 'Escape' && connectMode && onConnectModeChange) {
      event.preventDefault();
      event.stopPropagation();
      if (connectSourceId != null && onConnectSourceChange) onConnectSourceChange(null);
      else onConnectModeChange(false);
      return;
    }
    if (!fullscreen) return;
    event.stopPropagation();
    if (event.key !== 'Tab') return;
    const controls = [...graph.current.querySelectorAll('button:not([disabled]), [tabindex="0"]')].filter(node => node.getClientRects().length);
    const first = controls[0], last = controls.at(-1);
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  }

  function locateStart() {
    const root = people.find(person => positions[person.id] && links.some(link => same(link.manager_id, person.id)) && !links.some(link => same(link.user_id, person.id))) || people.find(person => positions[person.id]);
    if (!root || !canvas.current) return;
    const point = positions[root.id];
    canvas.current.scrollTo({ left: Math.max(0, point.x * zoom - 30), top: Math.max(0, point.y * zoom - canvas.current.clientHeight / 2 + (heights[root.id] || 160) * zoom / 2) });
  }

  function toggleBranch(id) {
    setCollapsed(previous => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function handlePersonClick(event, person) {
    if (connectMode && onAssignManager) {
      if (connectSourceId == null) {
        onConnectSourceChange?.(person.id);
        onSelect(person.id, { openPanel: false });
        setLayoutMessage(`Selected ${person.name} — now click a supervisor card above`);
        return;
      }
      if (same(connectSourceId, person.id)) {
        onConnectSourceChange?.(null);
        setLayoutMessage('Selection cleared — click any person card to assign their supervisor');
        return;
      }
      const check = canAssignManager ? canAssignManager(Number(connectSourceId), Number(person.id)) : { ok: true };
      if (!check.ok && !check.already) {
        setLayoutMessage(check.reason || 'Only HOF or Manager/Supervisor cards can be selected as a supervisor.');
        return;
      }
      const res = onAssignManager(Number(connectSourceId), Number(person.id), {
        additive: event.shiftKey,
        toggle: Boolean(check.already),
      });
      if (res?.ok) {
        clearManualFor(connectSourceId, res.message);
        if (!event.shiftKey) onConnectSourceChange?.(null);
      } else if (res?.message) {
        setLayoutMessage(res.message);
      }
      return;
    }
    onSelect(person.id);
  }

  const connectSourcePerson = connectSourceId != null ? people.find(p => same(p.id, connectSourceId)) : null;
  const selectedPerson = selected != null ? people.find(p => same(p.id, selected)) : null;

  return <div ref={graph} className="reporting-graph" onKeyDown={graphKeyboard}>
    <div className="org-toolbar org-zoom"><span className="org-map-caption"><Network size={16} />Reporting map</span>
      <button className="icon-button" aria-label="Zoom out chart" onClick={() => setZoom(value => Math.max(.5, value - .1))}><Minus size={16} /></button>
      <small aria-live="polite">{Math.round(zoom * 100)}%</small>
      <button className="icon-button" aria-label="Zoom in chart" onClick={() => setZoom(value => Math.min(1.5, value + .1))}><Plus size={16} /></button>
      <button className="icon-button" aria-label="Reset chart" onClick={() => { setZoom(1); setCollapsed(new Set()); }}><RotateCcw size={16} /></button>
      {onAssignManager && onConnectModeChange && (
        <button
          type="button"
          className={`btn btn-secondary btn-small org-connect-btn ${connectMode ? 'is-active' : ''}`}
          aria-pressed={connectMode}
          onClick={() => {
            const next = !connectMode;
            onConnectModeChange(next);
            if (!next) onConnectSourceChange?.(null);
            else if (selected != null) onConnectSourceChange?.(selected);
          }}
        >
          <Link2 size={15} />{connectMode ? 'Done connecting' : 'Connect supervisor'}
        </button>
      )}
      {editableLayout && <button className="btn btn-secondary btn-small" onClick={locateStart}><LocateFixed size={15} />Find head</button>}
      {editableLayout && <button className="btn btn-secondary btn-small org-auto-arrange" onClick={arrange}><WandSparkles size={15} />Auto arrange</button>}
      {fullscreen && dirty && onSave && (
        <>
          <button type="button" className="btn btn-secondary btn-small" disabled={saving} onClick={onDiscard}>Discard</button>
          <button type="button" className="btn btn-primary btn-small" disabled={saving} onClick={onSave}><Save size={14} />{saving ? 'Saving…' : `Save (${pendingCount})`}</button>
        </>
      )}
      <button ref={fullscreenButton} type="button" className="btn btn-secondary btn-small" onClick={toggleFullscreen}>{fullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}{fullscreen ? 'Exit fullscreen' : 'Fullscreen map'}</button>
    </div>
    {connectMode && onAssignManager && (
      <div className="org-connect-banner" role="status">
        <div className="org-connect-banner-copy">
          <span className="org-connect-step-badge">{connectSourcePerson ? 'Step 2 of 2' : 'Step 1 of 2'}</span>
          {connectSourcePerson ? (
            <span>
              Click a highlighted supervisor card above to assign for <strong>{connectSourcePerson.name}</strong>
              <small>(Hold Shift to add a 2nd supervisor · Esc to switch person)</small>
            </span>
          ) : (
            <span>
              Click any person card on the map whose supervisor you want to assign
              <small>(Or drag any card onto a supervisor card)</small>
            </span>
          )}
        </div>
        <div className="org-connect-banner-actions">
          {connectSourcePerson && (
            <button type="button" className="btn btn-secondary btn-small" onClick={() => onConnectSourceChange?.(null)}>
              Change person
            </button>
          )}
          <button type="button" className="btn btn-secondary btn-small" onClick={() => { onConnectSourceChange?.(null); onConnectModeChange?.(false); }}>
            <X size={13} />Exit connect mode
          </button>
        </div>
      </div>
    )}
    {editableLayout && !connectMode && (
      <div className="org-layout-hint">
        <span className="org-layout-hint-actions">
          <span>{onAssignManager ? 'Click card to edit · Drag grip onto a supervisor to assign (or empty space to arrange)' : 'Select to edit · Drag the grip to move'}</span>
          {onAssignManager && selectedPerson && onConnectModeChange && (
            <button
              type="button"
              className="org-quick-connect-link"
              onClick={() => {
                onConnectSourceChange?.(selectedPerson.id);
                onConnectModeChange(true);
              }}
            >
              <Link2 size={12} />Assign supervisor for {selectedPerson.name}
            </button>
          )}
        </span>
        <span role="status">{layoutMessage || (onAssignManager ? 'Drop on a supervisor card to assign · Drop on empty space to arrange' : 'Layout only · reporting managers stay unchanged')}</span>
      </div>
    )}
    <div ref={canvas} className="org-canvas" tabIndex={0} aria-label="Reporting chart, scroll to explore">
      <div style={{ width: width * zoom, height: height * zoom }}>
        <div className="org-scene" style={{ width, height, transform: `scale(${zoom})` }}>
          <svg width={width} height={height} aria-hidden="true">
            <defs>{[false, true].map(pending => <marker key={String(pending)} id={`${markerId}${pending ? '-pending' : ''}`} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto"><polygon points="0,0 8,4 0,8" fill={pending ? 'var(--theme-red, #b33229)' : 'var(--theme-muted, #7891ad)'} /></marker>)}</defs>
            {links.filter(link => positions[link.manager_id] && positions[link.user_id]).map(link => {
              const start = positions[link.manager_id];
              const end = positions[link.user_id];
              return <path key={`${link.manager_id}:${link.user_id}`} className={`${link.pending ? 'org-link-pending' : ''} ${same(link.manager_id, selected) || same(link.user_id, selected) ? 'org-link-selected' : ''}`}
                markerEnd={`url(#${markerId}${link.pending ? '-pending' : ''})`} d={reportingConnector(start, end, heights[link.manager_id], heights[link.user_id])} />;
            })}
          </svg>
          {people.filter(person => positions[person.id]).map(person => {
            const children = links.filter(link => same(link.manager_id, person.id)).length;
            const id = String(person.id);
            const isConnectSource = connectMode && connectSourceId != null && same(connectSourceId, id);
            const connectCheck = connectMode && connectSourceId != null && !isConnectSource && canAssignManager
              ? canAssignManager(Number(connectSourceId), Number(id))
              : null;
            const isConnectTarget = Boolean(connectCheck?.ok);
            const isConnectCurrent = Boolean(connectCheck?.already);
            const isConnectDim = connectMode && connectSourceId != null && !isConnectSource && !isConnectTarget && !isConnectCurrent;

            const isDropHover = dragging != null && dropHoverId != null && same(dropHoverId, id) && !same(dragging, id);
            const dropCheck = isDropHover && canAssignManager ? canAssignManager(Number(dragging), Number(id)) : null;
            const isDropValid = Boolean(isDropHover && (dropCheck?.ok || dropCheck?.already));
            const isDropInvalid = Boolean(isDropHover && dropCheck && !dropCheck.ok && !dropCheck.already);

            const nodeClasses = [
              'org-node',
              `org-${person.responsibility}`,
              same(person.id, selected) ? 'org-selected' : '',
              editableLayout ? 'org-layout-editable' : '',
              dragging === id ? 'org-dragging' : '',
              isConnectSource ? 'org-connect-source' : '',
              isConnectTarget ? 'org-connect-target' : '',
              isConnectCurrent ? 'org-connect-current' : '',
              isConnectDim ? 'org-connect-dim' : '',
              isDropValid ? 'org-drop-target' : '',
              isDropInvalid ? 'org-drop-invalid' : '',
            ].filter(Boolean).join(' ');

            return <div data-person-id={id} className={nodeClasses} key={id}
              style={{ left: positions[id].x, top: positions[id].y }}>
              {editableLayout && <button type="button" className="org-drag-handle" aria-label={`Move or drag ${person.name}`} title={onAssignManager ? 'Drag onto a supervisor card to assign, or onto empty canvas to arrange.' : 'Drag to arrange. Arrow keys move; Shift + arrow moves further.'} onPointerDown={event => startDrag(event, id)} onPointerMove={movePoint} onPointerUp={finishDrag} onPointerCancel={event => finishDrag(event, true)} onLostPointerCapture={event => finishDrag(event, true)} onKeyDown={event => moveWithKeyboard(event, id)}><GripVertical size={18} /></button>}
              <button className="org-person" title={`${person.name} — ${person.responsibility_title || person.designation || reportingRoles[person.responsibility]}`} aria-pressed={same(person.id, selected)} onClick={event => handlePersonClick(event, person)}>
                <Avatar name={person.name} src={person.avatar_url} small /><span>
                  <small>{reportingRoles[person.responsibility]}{person.is_active === false && ' · Inactive'}{showUnassigned && person.responsibility !== 'hof' && !links.some(link => same(link.user_id, id)) && ' · Unassigned'}</small>
                  <strong>{person.name}</strong><em>{person.responsibility_title || person.designation || 'Designation not set'}</em>
                </span>
              </button>
              {isDropValid && (
                <div className="org-node-action-pill is-drop">
                  <Link2 size={12} />Drop to report to {person.name.split(' ')[0]}
                </div>
              )}
              {isDropInvalid && (
                <div className="org-node-action-pill is-invalid">
                  {dropCheck?.reason || 'Cannot assign here'}
                </div>
              )}
              {!isDropHover && isConnectSource && (
                <div className="org-node-action-pill is-source">
                  <Link2 size={12} />Select supervisor above…
                </div>
              )}
              {!isDropHover && isConnectTarget && (
                <div className="org-node-action-pill">
                  <UserCheck size={12} />Click to assign as supervisor
                </div>
              )}
              {!isDropHover && isConnectCurrent && (
                <div className="org-node-action-pill is-current">
                  <UserCheck size={12} />Current supervisor · click to unlink
                </div>
              )}
              {children > 0 && <button className="org-branch" aria-expanded={!collapsed.has(id)} onClick={() => toggleBranch(id)}>{children} direct reports <ChevronRight size={12} /></button>}
            </div>;
          })}
        </div>
      </div>
    </div>
  </div>;
}
