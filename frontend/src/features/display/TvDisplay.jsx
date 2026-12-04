import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowRight,
  Award,
  CheckCircle2,
  ClipboardList,
  Clock3,
  Layers,
  Maximize,
  Minimize,
  Monitor,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Target,
  UserCheck,
  Users,
} from 'lucide-react';
import { request } from '../../services/api.js';
import './tv-display.css';
import { deliveryStats } from '../md/mdMetrics.js';

const pct = n => `${Number(Number(n || 0).toFixed(1))}%`;
const completion = rows => deliveryStats(rows).completion;
const formatTime = date => date.toLocaleTimeString('en-GB', { timeZone: 'Asia/Colombo' });
const initials = name => String(name || '').split(' ').filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';

function scoreTier(value) {
  if (value === null || value === undefined) return 'muted';
  if (value >= 60) return 'high';
  if (value >= 35) return 'mid';
  return 'low';
}

function perspectiveKey(label) {
  const s = String(label || '').toLowerCase();
  if (s.includes('financ')) return 'finance';
  if (s.includes('custom') || s.includes('stake')) return 'customer';
  if (s.includes('internal') || s.includes('process')) return 'internal';
  if (s.includes('learn') || s.includes('growth')) return 'learning';
  return 'default';
}

function RingGauge({ value, label = 'DEPT AVG SCORE', sublabel }) {
  const num = value === null || value === undefined ? null : Math.max(0, Math.min(100, Number(value)));
  const r = 64;
  const circ = 2 * Math.PI * r;
  const offset = num === null ? circ : circ * (1 - num / 100);
  const tier = scoreTier(num);

  return (
    <div className={`tv-ring tv-ring--${tier}`} role="img" aria-label={num === null ? 'No active score' : `${pct(num)} ${label}`}>
      <svg viewBox="0 0 156 156" className="tv-ring-svg">
        <defs>
          <linearGradient id="tvRingHigh" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#34d399" />
            <stop offset="100%" stopColor="#10b981" />
          </linearGradient>
          <linearGradient id="tvRingMid" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#38bdf8" />
            <stop offset="100%" stopColor="#6366f1" />
          </linearGradient>
          <linearGradient id="tvRingLow" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#fbbf24" />
            <stop offset="100%" stopColor="#f97316" />
          </linearGradient>
        </defs>
        <circle className="tv-ring-track" cx="78" cy="78" r={r} />
        <circle
          className="tv-ring-fill"
          cx="78"
          cy="78"
          r={r}
          strokeDasharray={circ}
          strokeDashoffset={offset}
          stroke={tier === 'high' ? 'url(#tvRingHigh)' : tier === 'mid' ? 'url(#tvRingMid)' : 'url(#tvRingLow)'}
        />
      </svg>
      <div className="tv-ring-center">
        <strong>{num === null ? '—' : Number(num.toFixed(1))}{num !== null && <small>%</small>}</strong>
        <span>{label}</span>
        {sublabel && <em>{sublabel}</em>}
      </div>
    </div>
  );
}

export default function TvDisplay({ paused }) {
  const params = new URLSearchParams(window.location.search);
  const [year, setYear] = useState(params.get('year') || String(new Date().getFullYear()));
  const [department, setDepartment] = useState(params.get('department') || 'all');
  const [snapshot, setSnapshot] = useState(null);
  const [error, setError] = useState(null);
  const [now, setNow] = useState(new Date());
  const [rotate, setRotate] = useState(params.get('rotate') === '1');
  const [cleanMode, setCleanMode] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(false);
  const [notice, setNotice] = useState('');
  const [refreshToken, setRefreshToken] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(30);
  const [teamPage, setTeamPage] = useState(0);
  const [screenHeight, setScreenHeight] = useState(window.innerHeight);
  const displayRef = useRef(null);
  const controlsTimer = useRef(null);
  const data = snapshot?.year === Number(year) ? snapshot : null;

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    const handleFullscreenChange = () => {
      setCleanMode(Boolean(document.fullscreenElement || document.webkitFullscreenElement));
      setControlsVisible(false);
      setNotice('');
    };
    const resize = () => setScreenHeight(window.innerHeight);
    window.addEventListener('resize', resize);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    return () => {
      clearInterval(timer);
      clearTimeout(controlsTimer.current);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
      window.removeEventListener('resize', resize);
    };
  }, []);

  useEffect(() => {
    if (paused) return;
    let cancelled = false;
    let activeRequest;
    const load = async () => {
      if (activeRequest || document.visibilityState !== 'visible') return;
      activeRequest = new AbortController();
      const timeout = setTimeout(() => activeRequest.abort(), 15000);
      try {
        const result = await request(`/display/workspace?year=${encodeURIComponent(year)}`, { signal: activeRequest.signal });
        if (cancelled) return;
        setSnapshot(result);
        setError(null);
        setDepartment(previous => {
          if (previous === 'all' || result.departments.some(item => String(item.id) === previous)) return previous;
          return String(result.departments[0]?.id || 'all');
        });
      } catch (err) {
        if (cancelled) return;
        const offline = err.status === 0 || err.status >= 500 || err.status === 408 || err.status === 429;
        setError({ message: err.message, offline });
        if (!offline) setSnapshot(null);
      } finally {
        clearTimeout(timeout);
        activeRequest = null;
      }
    };
    load();
    const timer = setInterval(load, 30000);
    window.addEventListener('focus', load);
    window.addEventListener('online', load);
    window.addEventListener('offline', load);
    document.addEventListener('visibilitychange', load);
    return () => {
      cancelled = true;
      activeRequest?.abort();
      clearInterval(timer);
      window.removeEventListener('focus', load);
      window.removeEventListener('online', load);
      window.removeEventListener('offline', load);
      document.removeEventListener('visibilitychange', load);
    };
  }, [year, paused, refreshToken]);

  useEffect(() => {
    window.history.replaceState(window.history.state, '', `/display?year=${encodeURIComponent(year)}&department=${encodeURIComponent(department)}&rotate=${rotate ? 1 : 0}`);
  }, [year, department, rotate]);

  const departments = data?.departments || [];
  const departmentIndex = departments.findIndex(item => String(item.id) === department);
  const nextDepartment = departments[(departmentIndex + 1) % departments.length];
  const nextDepartmentId = nextDepartment && String(nextDepartment.id);
  const rotationActive = rotate && !paused && !error && departments.length > 1;

  useEffect(() => {
    setSecondsLeft(30);
    if (!rotationActive) return;
    const deadline = performance.now() + 30000;
    const countdown = setInterval(() => setSecondsLeft(Math.max(0, Math.ceil((deadline - performance.now()) / 1000))), 200);
    const advance = setTimeout(() => setDepartment(nextDepartmentId), 30000);
    return () => { clearInterval(countdown); clearTimeout(advance); };
  }, [rotationActive, nextDepartmentId, department, year]);

  async function fullscreen() {
    clearTimeout(controlsTimer.current);
    setControlsVisible(false);
    setNotice('');
    if (cleanMode) {
      try {
        const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
        if (fsEl) {
          if (document.exitFullscreen) await document.exitFullscreen();
          else if (document.webkitExitFullscreen) await document.webkitExitFullscreen();
        }
        setCleanMode(false);
      } catch {
        setNotice('Press Esc to exit fullscreen.');
      }
      return;
    }
    setCleanMode(true);
    displayRef.current?.focus({ preventScroll: true });
    try {
      const root = document.documentElement;
      if (root.requestFullscreen) await root.requestFullscreen();
      else if (root.webkitRequestFullscreen) await root.webkitRequestFullscreen();
      else setNotice('Press F11 to fill the screen.');
    } catch {
      setNotice('Press F11 to fill the screen.');
    }
  }

  // Legacy activity rows (fallback when no individual Excel plans exist)
  const rows = (data?.activities || []).filter(r => department === 'all' || String(r.department_id) === department);
  const team = (data?.team || []).filter(person => department === 'all' || String(person.department_id) === department);

  // Deduplicate all staff across departments in scope
  const allStaffMap = new Map();
  for (const person of team) {
    const key = String(person.id);
    if (!allStaffMap.has(key)) {
      allStaffMap.set(key, { ...person });
    } else {
      const prev = allStaffMap.get(key);
      if ((person.assigned_tasks || 0) > (prev.assigned_tasks || 0) || person.has_individual_plan) {
        allStaffMap.set(key, { ...prev, ...person });
      }
    }
  }
  const allStaff = [...allStaffMap.values()];
  const activeStaff = allStaff
    .filter(p => p.has_individual_plan || (p.assigned_tasks || 0) > 0)
    .sort((a, b) => {
      const scoreA = a.live_score !== null && a.live_score !== undefined ? Number(a.live_score) : (a.assigned_tasks ? (a.approved_tasks / a.assigned_tasks) * 100 : -1);
      const scoreB = b.live_score !== null && b.live_score !== undefined ? Number(b.live_score) : (b.assigned_tasks ? (b.approved_tasks / b.assigned_tasks) * 100 : -1);
      return scoreB - scoreA || a.name.localeCompare(b.name);
    });

  const displayStaff = activeStaff.length > 0 ? activeStaff : allStaff.filter(p => p.responsibility === 'employee').sort((a, b) => a.name.localeCompare(b.name));
  const useIndividual = activeStaff.some(p => p.has_individual_plan);

  // Executive KPIs (live individual-plan totals when available, graceful fallback to legacy rows)
  const deptAvgScore = useIndividual
    ? Number((activeStaff.reduce((sum, s) => sum + Number(s.live_score || 0), 0) / Math.max(1, activeStaff.length)).toFixed(1))
    : completion(rows);
  const totalTasks = useIndividual
    ? activeStaff.reduce((sum, s) => sum + Number(s.assigned_tasks || 0), 0)
    : rows.length;
  const totalOp = activeStaff.reduce((sum, s) => sum + Number(s.operational_tasks || 0), 0);
  const totalDel = activeStaff.reduce((sum, s) => sum + Number(s.delivery_tasks || 0), 0);
  const totalApproved = useIndividual
    ? activeStaff.reduce((sum, s) => sum + Number(s.approved_tasks || 0), 0)
    : rows.filter(r => r.approved === 100).length;
  const totalPending = useIndividual
    ? activeStaff.reduce((sum, s) => sum + Number(s.pending_tasks || 0), 0)
    : rows.reduce((sum, r) => sum + r.pending, 0);
  const totalOverdue = useIndividual
    ? activeStaff.reduce((sum, s) => sum + Number(s.overdue_tasks || 0), 0)
    : rows.filter(r => r.overdue).length;

  const hofLeader = allStaff.find(p => p.responsibility === 'hof');
  const managerCount = allStaff.filter(p => p.responsibility === 'manager').length;

  const perspectives = data?.perspective_summary || [];
  const legacyKpis = Object.values(rows.reduce((groups, row) => {
    const key = `${row.key.split(':')[0]}:${row.department_id}:${row.kpa}:${row.kpi}`;
    if (!groups[key]) groups[key] = { key, label: row.kpi, rows: [] };
    groups[key].rows.push(row);
    return groups;
  }, {})).map(group => ({ ...group, score: completion(group.rows) || 0, tasks: group.rows.length, approved: group.rows.filter(r => r.approved === 100).length })).sort((a, b) => a.score - b.score).slice(0, 4);

  const teamPageSize = screenHeight < 820 ? 4 : 6;
  const teamPages = Math.max(1, Math.ceil(displayStaff.length / teamPageSize));
  useEffect(() => { setTeamPage(0); }, [department, year]);
  useEffect(() => {
    if (paused || teamPages < 2) return;
    const timer = setInterval(() => setTeamPage(p => (p + 1) % teamPages), 10000);
    return () => clearInterval(timer);
  }, [teamPages, paused, department, year]);

  const currentPageIndex = teamPage % teamPages;
  const visibleStaff = displayStaff.slice(currentPageIndex * teamPageSize, currentPageIndex * teamPageSize + teamPageSize);

  const deptTitle = department !== 'all'
    ? (departments.find(item => String(item.id) === department)?.name || 'Department')
    : (departments.length === 1 ? departments[0].name : 'All Permitted Departments');

  const status = paused ? 'Paused' : error?.offline ? 'Offline' : error ? 'Unavailable' : data ? 'Live' : 'Connecting';
  const lastUpdated = data && formatTime(new Date(data.as_of));

  return (
    <main ref={displayRef} tabIndex={-1} className={`tv-display${cleanMode ? ' tv-clean' : ''}`}>
      <header className="tv-topbar">
        <div className="tv-brand">
          <img src="/cpstl-logo.png" alt="CPSTL" />
          <div>
            <strong>CPSTL</strong>
            <span>PERFORMANCE MONITOR</span>
          </div>
        </div>

        <div className="tv-headline">
          <div className="tv-headline-eyebrow">
            <span className="tv-year-pill">{year} LIVE SCORECARD</span>
            <span className={`tv-live-pill tv-live-${status.toLowerCase()}`} role="status">
              <i />{status}
            </span>
            {lastUpdated && <span className="tv-updated">Updated {lastUpdated}</span>}
          </div>
          <h1 key={`${year}-${department}`}>{deptTitle}</h1>
        </div>

        <div className="tv-clock-cluster">
          <time>
            {formatTime(now)}
            <small>{now.toLocaleDateString('en-GB', { timeZone: 'Asia/Colombo', weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' })} · Sri Lanka</small>
          </time>
          <button
            type="button"
            className={`tv-ctrl-btn ${controlsVisible ? 'is-open' : ''}`}
            aria-expanded={controlsVisible}
            aria-controls="tv-display-controls"
            onClick={() => setControlsVisible(v => !v)}
          >
            <Settings2 size={16} />
            <span>Controls</span>
          </button>
        </div>
      </header>

      <div className="tv-accent-bar" role="progressbar" aria-label="Department rotation timer" aria-valuemin={0} aria-valuemax={30} aria-valuenow={rotationActive ? secondsLeft : 30}>
        <i key={`${year}-${department}-${rotationActive}-${nextDepartmentId}`} className={rotationActive ? 'tv-countdown-running' : ''} />
      </div>

      <div className={`tv-controls-dock ${controlsVisible ? 'is-visible' : ''}`}>
        <div id="tv-display-controls" className="tv-controls" role="group" aria-label="TV display controls">
          <Monitor size={16} />
          <select aria-label="TV performance year" value={year} onChange={e => { setError(null); setYear(e.target.value); }}>
            {[...new Set([year, ...(snapshot?.years || []).map(String)])].sort().reverse().map(v => <option key={v}>{v}</option>)}
          </select>
          <select aria-label="TV department" value={department} onChange={e => setDepartment(e.target.value)}>
            <option value="all">{departments.length === 1 ? departments[0].name : 'All permitted departments'}</option>
            {departments.length > 1 && departments.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
          {departments.length > 1 && (
            <label><input type="checkbox" checked={rotate} onChange={e => setRotate(e.target.checked)} />Rotate · 30s</label>
          )}
          <button type="button" onClick={() => setRefreshToken(t => t + 1)}><RefreshCw size={14} />Refresh</button>
          <button type="button" onClick={fullscreen}>{cleanMode ? <Minimize size={14} /> : <Maximize size={14} />}{cleanMode ? 'Exit fullscreen' : 'Fullscreen'}</button>
          <a href="/">Workspace<ArrowRight size={14} /></a>
        </div>
      </div>

      {notice && <p role="status" className="tv-notice">{notice}</p>}

      {paused ? (
        <div className="tv-empty"><ShieldCheck size={42} /><h2>Display paused</h2><p>Sign in again to continue viewing department performance.</p></div>
      ) : error && !data ? (
        <div className="tv-empty" role="alert"><AlertCircle size={42} /><h2>Display unavailable</h2><p>{error.message}</p></div>
      ) : !data ? (
        <div className="tv-empty"><Monitor size={42} /><h2>Connecting to live performance feed…</h2></div>
      ) : (
        <div key={`${year}-${department}`} className="tv-scene">
          {/* 5 Executive KPI Tiles */}
          <section className="tv-kpi-strip" aria-label="Department KPI summary">
            <article className="tv-stat-tile tv-stat-emerald">
              <span className="tv-stat-icon"><Target size={22} /></span>
              <div>
                <small>{useIndividual ? 'Department Avg Score' : 'Weighted Completion'}</small>
                <strong>{deptAvgScore === null ? '—' : pct(deptAvgScore)}</strong>
                <em>{useIndividual ? `Across ${activeStaff.length} active plans` : `${rows.length} activities`}</em>
              </div>
            </article>
            <article className="tv-stat-tile tv-stat-sky">
              <span className="tv-stat-icon"><Users size={22} /></span>
              <div>
                <small>Active Staff Plans</small>
                <strong>{activeStaff.length}<span className="tv-stat-denom"> / {allStaff.length}</span></strong>
                <em>{managerCount} managers · {Math.max(0, allStaff.length - managerCount - (hofLeader ? 1 : 0))} staff</em>
              </div>
            </article>
            <article className="tv-stat-tile tv-stat-indigo">
              <span className="tv-stat-icon"><ClipboardList size={22} /></span>
              <div>
                <small>Total Active Tasks</small>
                <strong>{totalTasks}</strong>
                <em>{useIndividual ? `${totalOp} operational · ${totalDel} delivery` : 'Tracked activities'}</em>
              </div>
            </article>
            <article className="tv-stat-tile tv-stat-teal">
              <span className="tv-stat-icon"><CheckCircle2 size={22} /></span>
              <div>
                <small>At 100% / Approved</small>
                <strong>{totalApproved}</strong>
                <em>{totalTasks ? `${Math.round((totalApproved / totalTasks) * 100)}% of all tasks` : 'Ready'}</em>
              </div>
            </article>
            <article className={`tv-stat-tile ${totalPending > 0 || totalOverdue > 0 ? 'tv-stat-amber' : 'tv-stat-calm'}`}>
              <span className="tv-stat-icon">{totalOverdue > 0 ? <AlertCircle size={22} /> : <Clock3 size={22} />}</span>
              <div>
                <small>{totalOverdue > 0 ? 'Pending / Overdue' : 'Awaiting Review'}</small>
                <strong>{totalPending}{totalOverdue > 0 ? ` / ${totalOverdue}` : ''}</strong>
                <em>{totalPending === 0 && totalOverdue === 0 ? 'All clear — no bottlenecks' : 'Requires supervisor action'}</em>
              </div>
            </article>
          </section>

          {/* Main 2-Column Executive Grid */}
          <div className="tv-main-grid">
            {/* Left Column: Hero Score Gauge + Balanced Scorecard Perspectives */}
            <aside className="tv-left-col">
              <section className="tv-panel tv-gauge-panel">
                <div className="tv-panel-head">
                  <span className="tv-eyebrow"><Activity size={14} />LIVE DEPARTMENT SCORE</span>
                  {hofLeader && <span className="tv-hof-chip"><ShieldCheck size={13} />HOF: {hofLeader.name}</span>}
                </div>
                <div className="tv-gauge-layout">
                  <RingGauge
                    value={deptAvgScore}
                    label={useIndividual ? 'DEPT AVERAGE' : 'WEIGHTED'}
                    sublabel={useIndividual ? `${activeStaff.length} plans` : `${rows.length} items`}
                  />
                  <div className="tv-gauge-breakdown">
                    <div className="tv-split-pill tv-split-op">
                      <span>Operational / SLA</span>
                      <strong>{totalOp}</strong>
                      <small>Starts at 100%</small>
                    </div>
                    <div className="tv-split-pill tv-split-del">
                      <span>Delivery Tasks</span>
                      <strong>{totalDel}</strong>
                      <small>Builds 0% → 100%</small>
                    </div>
                  </div>
                </div>
              </section>

              <section className="tv-panel tv-persp-panel">
                <div className="tv-panel-head">
                  <div>
                    <span className="tv-eyebrow"><Layers size={14} />BALANCED SCORECARD</span>
                    <h2>Performance by Perspective</h2>
                  </div>
                  <span className="tv-muted-tag">{year} Live</span>
                </div>
                <div className="tv-persp-list">
                  {(perspectives.length > 0 ? perspectives : legacyKpis).map(item => {
                    const pKey = perspectiveKey(item.label);
                    return (
                      <div className={`tv-persp-row tv-persp-${pKey}`} key={item.key || item.label}>
                        <div className="tv-persp-top">
                          <span className="tv-persp-name" title={item.label}>
                            <i className="tv-persp-dot" />
                            {item.label}
                          </span>
                          <span className="tv-persp-meta">
                            <small>{item.approved}/{item.tasks} tasks</small>
                            <strong>{pct(item.score)}</strong>
                          </span>
                        </div>
                        <div className="tv-persp-track">
                          <i style={{ width: `${Math.min(100, Math.max(0, Number(item.score || 0)))}%` }} />
                        </div>
                      </div>
                    );
                  })}
                  {perspectives.length === 0 && legacyKpis.length === 0 && (
                    <p className="tv-empty-inline">No published KPI perspectives in this scope yet.</p>
                  )}
                </div>
              </section>
            </aside>

            {/* Right Column: Live Staff Leaderboard Wall */}
            <section className="tv-panel tv-leaderboard-panel">
              <div className="tv-panel-head">
                <div>
                  <span className="tv-eyebrow"><Award size={14} />INDIVIDUAL KPI PERFORMANCE</span>
                  <h2>Staff Progress Leaderboard</h2>
                </div>
                <div className="tv-pager">
                  <span className="tv-pager-count">{activeStaff.length} active plans</span>
                  {teamPages > 1 && (
                    <div className="tv-pager-dots" role="tablist" aria-label="Leaderboard pages">
                      {Array.from({ length: teamPages }).map((_, idx) => (
                        <button
                          key={idx}
                          type="button"
                          className={idx === currentPageIndex ? 'is-active' : ''}
                          aria-label={`Page ${idx + 1} of ${teamPages}`}
                          onClick={() => setTeamPage(idx)}
                        />
                      ))}
                      <span className="tv-pager-num">{currentPageIndex + 1} / {teamPages}</span>
                    </div>
                  )}
                </div>
              </div>

              {visibleStaff.length === 0 ? (
                <div className="tv-empty-inline tv-empty-center">
                  <Users size={34} />
                  <strong>No active staff plans in this department yet</strong>
                  <span>Published individual KPI plans will appear here automatically.</span>
                </div>
              ) : (
                <div className="tv-staff-grid" key={`${department}-${currentPageIndex}`}>
                  {visibleStaff.map((person, idx) => {
                    const rank = currentPageIndex * teamPageSize + idx + 1;
                    const score = person.live_score !== null && person.live_score !== undefined
                      ? Number(person.live_score)
                      : (person.assigned_tasks ? (person.approved_tasks / person.assigned_tasks) * 100 : null);
                    const tier = scoreTier(score);
                    const roleLabel = person.responsibility === 'hof' ? 'HOF' : person.responsibility === 'manager' ? 'Manager' : 'Staff';
                    return (
                      <article className={`tv-staff-card tv-card-tier-${tier} ${rank <= 3 && score !== null ? `tv-rank-${rank}` : ''}`} key={person.id}>
                        <div className="tv-staff-top">
                          <span className="tv-rank-badge">#{rank}</span>
                          <span className="tv-staff-avatar">{person.avatar_url ? <img src={person.avatar_url} alt={`${person.name} photo`} style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 'inherit', display: 'block' }} /> : initials(person.name)}</span>
                          <div className="tv-staff-id">
                            <div className="tv-staff-name-row">
                              <h3 title={person.name}>{person.name}</h3>
                              <span className={`tv-role-chip tv-role-${person.responsibility}`}>{roleLabel}</span>
                            </div>
                            <p title={person.designation}>
                              {person.employee_number ? `EPF ${person.employee_number}` : ''}
                              {person.employee_number && person.designation ? ' · ' : ''}
                              {person.designation || 'Team member'}
                            </p>
                          </div>
                          <div className={`tv-staff-score tv-score-${tier}`}>
                            <strong>{score === null ? '—' : Number(score.toFixed(1))}{score !== null && <small>%</small>}</strong>
                            <span>LIVE SCORE</span>
                          </div>
                        </div>

                        <div className="tv-staff-bar">
                          <i className={`tv-bar-${tier}`} style={{ width: `${Math.min(100, Math.max(0, score || 0))}%` }} />
                        </div>

                        <div className="tv-staff-metrics">
                          <div><strong>{person.assigned_tasks || 0}</strong><span>Tasks</span></div>
                          <div className="is-emerald"><strong>{person.operational_tasks || 0}</strong><span>Operational</span></div>
                          <div className="is-sky"><strong>{person.delivery_tasks ?? Math.max(0, (person.assigned_tasks || 0) - (person.operational_tasks || 0))}</strong><span>Delivery</span></div>
                          <div className={person.pending_tasks ? 'is-amber' : ''}><strong>{person.pending_tasks || 0}</strong><span>In Review</span></div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}

              <div className="tv-leaderboard-foot">
                <span><UserCheck size={13} />Independent individual scores · Ranked highest to lowest</span>
                <span>{teamPages > 1 ? 'Auto-rotates every 10s · Click dots to switch' : `${allStaff.length} total department staff`}</span>
              </div>
            </section>
          </div>
        </div>
      )}

      <footer className="tv-footer">
        <div className={`tv-status-banner ${totalOverdue > 0 ? 'is-alert' : totalPending > 0 ? 'is-warn' : 'is-ok'}`}>
          {totalOverdue > 0 ? (
            <><AlertCircle size={14} /><strong>{totalOverdue} overdue task{totalOverdue === 1 ? '' : 's'}</strong><span>Require immediate supervisor follow-up</span></>
          ) : totalPending > 0 ? (
            <><Clock3 size={14} /><strong>{totalPending} submission{totalPending === 1 ? '' : 's'} awaiting review</strong><span>Supervisors can approve marks in Team &amp; reviews</span></>
          ) : (
            <><CheckCircle2 size={14} /><strong>ALL CLEAR</strong><span>No overdue tasks or pending bottlenecks in this department</span></>
          )}
        </div>
        <div className="tv-footer-meta">
          <span><ShieldCheck size={12} />{deptTitle} · Read only</span>
          <span><RefreshCw size={12} />Auto-refresh · 30s</span>
        </div>
      </footer>
    </main>
  );
}
