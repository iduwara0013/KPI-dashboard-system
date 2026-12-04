import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle, ArrowDown, ArrowLeft, ArrowUp, BarChart3, CalendarDays, CheckCircle2,
  ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Clock3, Download, FileText,
  History, List, LoaderCircle, RefreshCw, Search, Target, Users, X,
} from 'lucide-react';
import { request } from '../../services/api.js';
import { Avatar, Badge, Brand, Empty, ErrorBox, Field, Modal } from '../../components/ui.jsx';
import { safeHref } from '../../utils/safeHref.js';
import './monthlyKpi.css';

const statuses = {
  pending_measurement: ['Pending measurement', 'neutral'],
  submitted: ['Awaiting review', 'blue'],
  needs_correction: ['Needs correction', 'amber'],
  approved: ['Approved', 'green'],
  superseded: ['Superseded', 'neutral'],
};
const number = new Intl.NumberFormat('en', { maximumFractionDigits: 4 });
const format = (value, unit) => value === null ? '—' : `${number.format(value)}${unit === 'percent' ? '%' : ` ${unit}`}`;
const gapText = (value, unit) => value === null ? '—' : `${value > 0 ? '+' : ''}${format(value, unit === 'percent' ? 'pp' : unit)}`;
const context = row => ({ plan_id: row.plan_id, kpi_code: row.kpi_code, context: row.context });
const monthNames = [
  ['01', 'January'], ['02', 'February'], ['03', 'March'], ['04', 'April'],
  ['05', 'May'], ['06', 'June'], ['07', 'July'], ['08', 'August'],
  ['09', 'September'], ['10', 'October'], ['11', 'November'], ['12', 'December'],
];

function periodParts(value) {
  const match = /^(\d{4})-(\d{2})$/.exec(String(value || ''));
  if (match) return { year: Number(match[1]), month: match[2] };
  const now = new Date();
  return { year: now.getFullYear(), month: String(now.getMonth() + 1).padStart(2, '0') };
}

function yearChoices(activeYear) {
  const current = new Date().getFullYear();
  const min = Math.min(current - 4, activeYear);
  const max = Math.max(current + 2, activeYear);
  const years = [];
  for (let y = max; y >= min; y -= 1) years.push(y);
  return years;
}

function csvCell(value) {
  const raw = String(value ?? '');
  const safe = /^\s*[=+\-@]|^[\t\r\n]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replaceAll('"', '""')}"`;
}

function pageButtons(current, total) {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  if (start > 2) pages.push('…');
  for (let p = start; p <= end; p += 1) pages.push(p);
  if (end < total - 1) pages.push('…');
  pages.push(total);
  return pages;
}

function splitNumberedPoints(text) {
  const raw = String(text || '').trim();
  if (!raw) return [];
  const matches = raw.split(/(?=(?:^|\s)\d{1,2}\.\s*[A-Za-z])/).map(s => s.trim().replace(/^\d{1,2}\.\s*/, '')).filter(Boolean);
  return matches.length >= 2 ? matches : [];
}

function rowHasActions(row) {
  return Boolean(row.can_submit || row.can_review || (row.history && row.history.length > 0));
}

export default function MonthlyKpiWorkspace({ session, embedded = false, notificationTarget }) {
  const [period, setPeriod] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [refresh, setRefresh] = useState(0);
  const [filter, setFilter] = useState('all');
  const [department, setDepartment] = useState('all');
  const [query, setQuery] = useState('');
  const [viewMode, setViewMode] = useState('table');
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(1);
  const [expandedRows, setExpandedRows] = useState(() => new Set());
  const [openSources, setOpenSources] = useState(() => new Set());
  const [action, setAction] = useState(null);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let current = true;
    request(`/kpi-results/workspace${period ? `?period=${period}` : ''}`).then(result => {
      if (current) setData({ ...result, notification_token: notificationTarget?.token });
    }).catch(err => {
      if (current) setError(err);
    });
    return () => { current = false; };
  }, [period, refresh]);

  function reload() {
    setData(null);
    setError(null);
    setRefresh(count => count + 1);
  }

  function changePeriod(value) {
    if (!value || value === (period || data?.period)) return;
    setData(null);
    setError(null);
    setNotice('');
    setDepartment('all');
    setPage(1);
    setPeriod(value);
  }

  function toggleSet(setter, key) {
    setter(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  }

  const openedNotification = useRef(null);
  useEffect(() => {
    if (notificationTarget?.workspace !== 'results') return;
    setPeriod(notificationTarget.period);
    setData(null);
    setError(null);
    setFilter('all');
    setDepartment('all');
    setQuery('');
    setPage(1);
    setAction(null);
    setRefresh(count => count + 1);
  }, [notificationTarget]);

  useEffect(() => {
    if (!data || data.notification_token !== notificationTarget?.token || notificationTarget?.workspace !== 'results' || data.period !== notificationTarget.period || openedNotification.current === notificationTarget.token) return;
    openedNotification.current = notificationTarget.token;
    const row = data.rows.find(item => String(item.plan_id) === String(notificationTarget.plan_id) && item.kpi_code === notificationTarget.kpi_code);
    if (!row) { setNotice('This KPI is no longer available in your current scope.'); return; }
    const currentAttempt = Number(row.attempt) === Number(notificationTarget.attempt);
    setAction({ row, kind: currentAttempt && row.can_review ? 'review' : currentAttempt && row.status === 'needs_correction' && row.can_submit ? 'submit' : 'history' });
  }, [data, notificationTarget]);

  const rows = useMemo(() => data?.rows ?? [], [data]);
  const departments = useMemo(() => [...new Set(rows.map(row => row.department))].sort(), [rows]);

  const scopedRows = useMemo(() => {
    const term = query.trim().toLowerCase();
    return rows.filter(row => {
      if (department !== 'all' && row.department !== department) return false;
      if (!term) return true;
      return [row.title, row.kpa, row.department, row.plan_code, row.kpi_code, row.reporter, row.reviewer]
        .some(value => String(value || '').toLowerCase().includes(term));
    });
  }, [rows, department, query]);

  const counts = useMemo(() => ({
    all: scopedRows.length,
    pending_measurement: scopedRows.filter(row => row.status === 'pending_measurement').length,
    submitted: scopedRows.filter(row => row.status === 'submitted').length,
    needs_correction: scopedRows.filter(row => row.status === 'needs_correction').length,
    approved: scopedRows.filter(row => row.status === 'approved').length,
  }), [scopedRows]);

  const visibleRows = useMemo(
    () => scopedRows.filter(row => filter === 'all' || row.status === filter),
    [scopedRows, filter]
  );

  const groupedByOwner = useMemo(() => {
    const map = new Map();
    for (const row of visibleRows) {
      const ownerKey = row.archived ? '__archived__' : (row.reporter || '__unassigned__');
      if (!map.has(ownerKey)) {
        map.set(ownerKey, {
          key: ownerKey,
          name: row.archived ? 'Archived KPIs' : (row.reporter || 'Owner needs assignment'),
          reviewer: row.self_confirm ? 'Self-confirmed (HOF)' : row.reviewer || '',
          department: row.department,
          rows: [],
          approved: 0,
          submitted: 0,
          pending: 0,
        });
      }
      const group = map.get(ownerKey);
      group.rows.push(row);
      if (row.status === 'approved') group.approved += 1;
      else if (row.status === 'submitted') group.submitted += 1;
      else if (row.status === 'pending_measurement') group.pending += 1;
    }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [visibleRows]);

  const totalPages = Math.max(1, Math.ceil(visibleRows.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedRows = useMemo(
    () => visibleRows.slice((safePage - 1) * pageSize, safePage * pageSize),
    [visibleRows, safePage, pageSize]
  );

  const activePeriod = periodParts(period || data?.period);
  const years = yearChoices(activePeriod.year);
  const activeMonthName = monthNames.find(([code]) => code === activePeriod.month)?.[1] || activePeriod.month;
  const approvedPct = counts.all > 0 ? Math.round((counts.approved / counts.all) * 100) : 0;

  function selectStatus(next) {
    setFilter(next);
    setPage(1);
  }

  function exportCsv() {
    if (!visibleRows.length) return;
    const header = ['Period', 'Plan Code', 'KPI Code', 'Department', 'KPA', 'KPI Title', 'Owner / Reporter', 'Reviewer', 'Target', 'Direction', 'Actual', 'Gap', 'Status'];
    const lines = [
      header.map(csvCell).join(','),
      ...visibleRows.map(row => [
        data?.period || `${activePeriod.year}-${activePeriod.month}`,
        row.plan_code,
        row.kpi_code,
        row.department,
        row.kpa,
        row.title,
        row.reporter || 'Unassigned',
        row.self_confirm ? 'Self-confirmed (HOF)' : row.reviewer || 'Unassigned',
        format(row.target, row.unit),
        row.direction === 'lower' ? 'Lower is better' : 'Higher is better',
        format(row.actual, row.unit),
        gapText(row.gap, row.unit),
        statuses[row.status]?.[0] || row.status,
      ].map(csvCell).join(',')),
    ];
    const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `cpstl-monthly-kpi-${data?.period || `${activePeriod.year}-${activePeriod.month}`}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function renderTable(list, { hideOwner = false } = {}) {
    const showActions = list.some(rowHasActions);
    return (
      <div className="table-scroll">
        <table className="monthly-kpi-table">
          <thead>
            <tr>
              <th>KPI / Responsibility</th>
              {!hideOwner && <th>Owner / Reviewer</th>}
              <th>Target</th>
              <th>Actual</th>
              <th>Gap</th>
              <th>Status</th>
              {showActions && <th>Actions</th>}
            </tr>
          </thead>
          <tbody>
            {list.map((row, idx) => {
              const key = `${row.plan_id}:${row.kpi_code}`;
              const [label, tone] = statuses[row.status] || [row.status || 'Unknown', 'neutral'];
              const points = splitNumberedPoints(row.title);
              const isLong = points.length >= 2 || String(row.title || '').length > 135;
              const isExpanded = expandedRows.has(key);
              const sourceOpen = openSources.has(key);

              return <tr key={key}>
                <td>
                  <div className="mkpi-kpi-cell">
                    <div className="mkpi-kpi-header-line">
                      <span className="mkpi-kpi-badge">{row.kpi_code}</span>
                      {row.kpa && <span className="mkpi-kpa-title">{row.kpa}</span>}
                    </div>

                    {isExpanded && points.length >= 2 ? (
                      <ol className="mkpi-kpi-points">
                        {points.map((pt, i) => <li key={i}>{pt}</li>)}
                      </ol>
                    ) : (
                      <div className={`mkpi-kpi-desc ${isLong && !isExpanded ? 'is-clamped' : ''}`}>
                        {row.title}
                      </div>
                    )}

                    <div className="mkpi-kpi-foot-row">
                      <span className="mkpi-dept-tag">{row.department}</span>
                      <span className="mkpi-code-tag">{row.plan_code}</span>
                      {isLong && (
                        <button
                          type="button"
                          className="mkpi-inline-toggle"
                          onClick={() => toggleSet(setExpandedRows, key)}
                        >
                          {isExpanded ? <><ChevronUp size={12} /> Show less</> : <><ChevronDown size={12} /> {points.length >= 2 ? `Show all ${points.length} points` : 'Show full'}</>}
                        </button>
                      )}
                      {row.source_document && (
                        <button
                          type="button"
                          className="mkpi-inline-toggle"
                          onClick={() => toggleSet(setOpenSources, key)}
                        >
                          <FileText size={11} /> {sourceOpen ? 'Hide sources' : 'Sources'}
                        </button>
                      )}
                    </div>

                    {row.source_document && sourceOpen && (
                      <div className="mkpi-source-drawer">{row.source_document}</div>
                    )}
                  </div>
                </td>
                {!hideOwner && (
                  <td>
                    {row.archived ? <Badge>Archived KPI</Badge> : (
                      <div className="mkpi-owner-cell">
                        <Avatar name={row.reporter || '?'} index={idx} small />
                        <div className="mkpi-owner-copy">
                          <strong>{row.reporter || 'Owner needs assignment'}</strong>
                          <small>{row.self_confirm ? 'HOF confirms the result' : row.reviewer ? `Reviewer: ${row.reviewer}` : 'Reviewer needs assignment'}</small>
                        </div>
                      </div>
                    )}
                  </td>
                )}
                <td>
                  <div className="mkpi-num-cell">
                    <strong>{format(row.target, row.unit)}</strong>
                    <span className="mkpi-dir-tag">
                      {row.direction === 'lower' ? <><ArrowDown size={11} /> Lower</> : <><ArrowUp size={11} /> Higher</>}
                    </span>
                  </div>
                </td>
                <td>
                  <div className="mkpi-num-cell">
                    <strong>{format(row.actual, row.unit)}</strong>
                  </div>
                </td>
                <td>
                  <span className={`mkpi-gap-pill ${row.gap < 0 ? 'kpi-gap-negative' : row.gap > 0 ? 'kpi-gap-positive' : ''}`}>
                    {gapText(row.gap, row.unit)}
                  </span>
                </td>
                <td>
                  <span className={`mkpi-status-pill tone-${tone}`}>{label}</span>
                </td>
                {showActions && (
                  <td>
                    <div className="monthly-kpi-actions">
                      {row.can_submit && <button className="btn btn-primary btn-small" onClick={() => setAction({ row, kind: 'submit' })}>{row.attempt ? 'Submit new result' : 'Enter actual'}</button>}
                      {row.can_review && <button className="btn btn-primary btn-small" onClick={() => setAction({ row, kind: 'review' })}>Review result</button>}
                      {row.history.length > 0 && <button className="btn btn-secondary btn-small" onClick={() => setAction({ row, kind: 'history' })}><History size={13} />History</button>}
                    </div>
                  </td>
                )}
              </tr>;
            })}
          </tbody>
        </table>
      </div>
    );
  }

  const Content = embedded ? 'div' : 'main';
  return <div className={`monthly-kpi ${embedded ? 'workspace-embedded' : ''}`}>
    {!embedded && <header className="monthly-kpi-header">
      <a className="brand" href="/" aria-label="CPSTL workspace"><Brand /></a>
      <div><a className="btn btn-secondary" href="/"><ArrowLeft size={16} />Back to workspace</a><Avatar name={session.name} src={session.avatar_url} small /></div>
    </header>}
    <Content className="monthly-kpi-shell">
      <section className="mkpi-hero" aria-label="Monthly KPI results overview">
        <div className="mkpi-hero-top">
          <div className="mkpi-hero-copy">
            <div className="mkpi-eyebrow-row">
              <span className="bento-hero-eyebrow"><span className="bento-hero-dot" />CPSTL · Monthly Measurement Register</span>
              <span className="mkpi-period-chip"><CalendarDays size={12} />{activeMonthName} {activePeriod.year}</span>
              {session.system_role === 'md' && <span className="mkpi-readonly-chip">Read-only access</span>}
            </div>
            <h1>Monthly KPI Results</h1>
            <p className="mkpi-hero-sub">Record monthly actuals against published KPI targets, verify supporting evidence, and track target performance gaps.</p>
          </div>

          <div className="mkpi-hero-controls">
            <div className="mkpi-period-box" role="group" aria-label="Reporting month">
              <CalendarDays size={15} />
              <select
                aria-label="Reporting month"
                value={activePeriod.month}
                onChange={event => changePeriod(`${activePeriod.year}-${event.target.value}`)}
              >
                {monthNames.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
              </select>
              <select
                aria-label="Reporting year"
                value={String(activePeriod.year)}
                onChange={event => changePeriod(`${event.target.value}-${activePeriod.month}`)}
              >
                {years.map(y => <option key={y} value={String(y)}>{y}</option>)}
              </select>
            </div>
            <button type="button" className="mkpi-hero-btn" disabled={!visibleRows.length} onClick={exportCsv}>
              <Download size={14} /> Export CSV
            </button>
            <button type="button" className="mkpi-hero-btn" disabled={!data && !error} onClick={reload}>
              <RefreshCw size={14} /> Refresh
            </button>
          </div>
        </div>

        <div className="mkpi-metrics">
          <button type="button" className={`mkpi-metric ${filter === 'all' ? 'is-active' : ''}`} onClick={() => selectStatus('all')}>
            <div className="mkpi-metric-head"><span>Monthly KPIs</span><span className="mkpi-metric-icon"><Target size={14} /></span></div>
            <div className="mkpi-metric-val-row"><strong>{data ? counts.all : '—'}</strong></div>
          </button>
          <button type="button" className={`mkpi-metric ${filter === 'pending_measurement' ? 'is-active' : ''}`} onClick={() => selectStatus(filter === 'pending_measurement' ? 'all' : 'pending_measurement')}>
            <div className="mkpi-metric-head"><span>Pending measurement</span><span className="mkpi-metric-icon is-amber"><CalendarDays size={14} /></span></div>
            <div className="mkpi-metric-val-row"><strong>{data ? counts.pending_measurement : '—'}</strong></div>
          </button>
          <button type="button" className={`mkpi-metric ${filter === 'submitted' ? 'is-active' : ''}`} onClick={() => selectStatus(filter === 'submitted' ? 'all' : 'submitted')}>
            <div className="mkpi-metric-head"><span>Awaiting review</span><span className="mkpi-metric-icon is-blue"><Clock3 size={14} /></span></div>
            <div className="mkpi-metric-val-row"><strong>{data ? counts.submitted : '—'}</strong></div>
          </button>
          <button type="button" className={`mkpi-metric ${filter === 'approved' ? 'is-active' : ''}`} onClick={() => selectStatus(filter === 'approved' ? 'all' : 'approved')}>
            <div className="mkpi-metric-head"><span>Approved results</span><span className="mkpi-metric-icon is-green"><CheckCircle2 size={14} /></span></div>
            <div className="mkpi-metric-val-row">
              <strong>{data ? counts.approved : '—'}</strong>
              {data && counts.all > 0 && <span className="mkpi-metric-pct">{approvedPct}%</span>}
            </div>
            <div className="mkpi-metric-bar"><span style={{ width: `${approvedPct}%` }} /></div>
          </button>
        </div>
      </section>

      {notice && <p className="monthly-kpi-notice" role="status"><CheckCircle2 size={16} /><span>{notice}</span></p>}
      <ErrorBox error={error} />
      {data?.future && <p className="monthly-kpi-notice is-amber"><AlertCircle size={16} /><span>This reporting month has yet to begin. Submission opens at the start of the month.</span></p>}

      <section className="mkpi-surface" aria-label="Monthly KPI results register">
        <div className="mkpi-toolbar">
          <div className="mkpi-toolbar-row">
            <div className="mkpi-toolbar-title">
              <h2>Results register</h2>
              <span>Positive gap = better than target · {visibleRows.length} KPI{visibleRows.length === 1 ? '' : 's'} shown</span>
            </div>
            <div className="mkpi-status-pills" role="tablist" aria-label="Filter by status">
              {[
                ['all', 'All', counts.all],
                ['pending_measurement', 'Pending', counts.pending_measurement],
                ['submitted', 'Awaiting review', counts.submitted],
                ...(counts.needs_correction > 0 ? [['needs_correction', 'Needs correction', counts.needs_correction]] : []),
                ['approved', 'Approved', counts.approved],
              ].map(([key, label, count]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={filter === key}
                  className={`mkpi-pill-btn ${filter === key ? 'is-active' : ''}`}
                  onClick={() => selectStatus(key)}
                >
                  <span>{label}</span>
                  <span className="mkpi-pill-count">{data ? count : 0}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="mkpi-controls-row">
            <label className="mkpi-search">
              <Search size={15} />
              <input
                aria-label="Search monthly KPIs"
                placeholder="Search KPI, KPA, plan code, owner or reviewer…"
                value={query}
                onChange={event => { setQuery(event.target.value); setPage(1); }}
              />
              {query && (
                <button type="button" className="icon-button" aria-label="Clear search" onClick={() => { setQuery(''); setPage(1); }} style={{ padding: 2 }}>
                  <X size={13} />
                </button>
              )}
            </label>
            <select
              className="mkpi-select"
              aria-label="Filter by department"
              value={department}
              onChange={event => { setDepartment(event.target.value); setPage(1); }}
            >
              <option value="all">All visible departments</option>
              {departments.map(name => <option key={name} value={name}>{name}</option>)}
            </select>
            <div className="mkpi-view-switch" role="group" aria-label="Register layout">
              <button type="button" className={`mkpi-view-btn ${viewMode === 'table' ? 'is-active' : ''}`} onClick={() => setViewMode('table')}>
                <List size={14} /> Table
              </button>
              <button type="button" className={`mkpi-view-btn ${viewMode === 'grouped' ? 'is-active' : ''}`} onClick={() => setViewMode('grouped')}>
                <Users size={14} /> By owner
              </button>
            </div>
          </div>
        </div>

        {!data && !error ? (
          <div className="mkpi-loading-box" role="status">
            <LoaderCircle size={18} className="spin" />
            <span>Loading monthly results for {activeMonthName} {activePeriod.year}…</span>
          </div>
        ) : visibleRows.length === 0 ? (
          <div style={{ padding: '24px 16px' }}>
            <Empty
              icon={BarChart3}
              title={rows.length ? 'No results match your filters' : 'No monthly KPIs for this period'}
              text={rows.length ? 'Try clearing the search term or choosing a different department or status.' : 'This workspace shows published KPIs with a Monthly monitoring frequency that you have access to.'}
              action={rows.length ? (
                <button type="button" className="btn btn-secondary" onClick={() => { setQuery(''); setDepartment('all'); setFilter('all'); setPage(1); }}>
                  Reset filters
                </button>
              ) : null}
            />
          </div>
        ) : viewMode === 'grouped' ? (
          <div className="mkpi-owner-groups">
            {groupedByOwner.map((group, gIdx) => (
              <details className="mkpi-owner-group" key={group.key} open={gIdx === 0 || groupedByOwner.length <= 3}>
                <summary className="mkpi-owner-group-head">
                  <div className="mkpi-owner-group-id">
                    <ChevronRight size={16} className="mkpi-group-chevron" />
                    <Avatar name={group.name} index={gIdx} small />
                    <div>
                      <strong>{group.name}</strong>
                      <small>{group.department}{group.reviewer ? ` · Reviewer: ${group.reviewer}` : ''}</small>
                    </div>
                  </div>
                  <div className="mkpi-owner-group-stats">
                    <span className="mkpi-status-pill tone-neutral">{group.rows.length} KPI{group.rows.length === 1 ? '' : 's'}</span>
                    {group.approved > 0 && <span className="mkpi-status-pill tone-green">{group.approved} approved</span>}
                    {group.submitted > 0 && <span className="mkpi-status-pill tone-blue">{group.submitted} awaiting</span>}
                    {group.pending > 0 && <span className="mkpi-status-pill tone-amber">{group.pending} pending</span>}
                  </div>
                </summary>
                {renderTable(group.rows, { hideOwner: true })}
              </details>
            ))}
          </div>
        ) : (
          <>
            {renderTable(pagedRows)}

            <div className="people-dir-footer">
              <div className="people-dir-footer-left">
                <span>
                  Showing {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, visibleRows.length)} of {visibleRows.length} monthly KPI{visibleRows.length === 1 ? '' : 's'}
                </span>
                <label className="people-dir-pagesize">
                  <span>Rows</span>
                  <select value={pageSize} onChange={event => { setPageSize(Number(event.target.value)); setPage(1); }}>
                    {[15, 25, 50, 100].map(size => <option key={size} value={size}>{size}</option>)}
                  </select>
                </label>
              </div>
              {totalPages > 1 && (
                <div className="people-dir-pages" role="navigation" aria-label="Monthly KPI pages">
                  <button type="button" className="people-dir-page-btn" disabled={safePage <= 1} aria-label="Previous page" onClick={() => setPage(p => Math.max(1, p - 1))}>
                    <ChevronLeft size={15} />
                  </button>
                  {pageButtons(safePage, totalPages).map((item, idx) => item === '…' ? (
                    <span key={`gap-${idx}`} style={{ padding: '0 4px', color: 'var(--theme-muted, #64748b)' }}>…</span>
                  ) : (
                    <button
                      key={item}
                      type="button"
                      className={`people-dir-page-btn ${item === safePage ? 'is-active' : ''}`}
                      onClick={() => setPage(item)}
                    >
                      {item}
                    </button>
                  ))}
                  <button type="button" className="people-dir-page-btn" disabled={safePage >= totalPages} aria-label="Next page" onClick={() => setPage(p => Math.min(totalPages, p + 1))}>
                    <ChevronRight size={15} />
                  </button>
                </div>
              )}
            </div>
          </>
        )}
      </section>
    </Content>
    {action && data && <ResultModal key={`${action.kind}-${action.row.plan_id}-${action.row.kpi_code}`} {...action} month={Number(data.period.slice(5))} period={data.period}
      onClose={() => setAction(null)} onSaved={message => { setNotice(message); setAction(null); reload(); }} />}
  </div>;
}

function ResultModal({ row, kind, month, period, onClose, onSaved }) {
  const isCorrection = row.status === 'needs_correction';
  const [actual, setActual] = useState(isCorrection ? row.actual ?? '' : '');
  const [evidence, setEvidence] = useState(isCorrection ? row.history[0]?.evidence ?? '' : '');
  const [url, setUrl] = useState(isCorrection ? row.history[0]?.evidence_url ?? '' : '');
  const [files, setFiles] = useState([]);
  const [decision, setDecision] = useState('approved');
  const [note, setNote] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const titles = { submit: row.self_confirm ? 'Confirm monthly result' : 'Submit monthly result', review: 'Review monthly result', history: 'Monthly result history' };

  async function submit(event) {
    event.preventDefault();
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setError(null);
    const fields = { ...context(row), month, attempt: row.attempt };
    let body;
    if (kind === 'submit') {
      if (files.length > 0) {
        body = new FormData();
        Object.entries({ ...fields, actual_value: actual, evidence }).forEach(([k, v]) => body.append(k, String(v)));
        if (url) body.append('evidence_url', url);
        files.forEach(file => body.append('attachments[]', file));
      } else {
        body = { ...fields, actual_value: actual, evidence, evidence_url: url || null };
      }
    } else {
      body = { ...fields, decision, review_note: note || null };
    }
    try {
      const response = await request(`/kpi-results/${kind}`, { method: 'POST', body });
      onSaved(response.message);
    } catch (err) {
      setError(err);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return <Modal className="person-modal" title={titles[kind]} subtitle={`${row.title} · ${period}`} onClose={() => { if (!saving.current) onClose(); }}>
    {kind === 'history' ? <div className="modal-body person-modal-body monthly-kpi-history">{row.history.map(item => <Submission key={item.attempt} item={item} unit={row.unit} />)}</div> :
      <form onSubmit={submit}>
        <div className="modal-body person-modal-body">
          <ErrorBox error={error} />
          {kind === 'submit' && <>
            <p className="monthly-kpi-note">Published target for this result is <strong>{format(row.target, row.unit)}</strong> ({row.direction === 'lower' ? 'Lower is better' : 'Higher is better'}).</p>
            {row.source_document && <p className="monthly-kpi-note" style={{ whiteSpace: 'pre-line' }}><strong>Source document for evaluation</strong><br />{row.source_document}</p>}
            {row.status === 'needs_correction' && row.history?.[0]?.review_note && <p className="monthly-kpi-note is-warn"><strong>Requested correction</strong><br />{row.history[0].review_note}</p>}
            <div className="person-form-section">
              <div className="person-form-section-head">
                <span className="person-form-step">01</span>
                <div>
                  <h3>Actual measurement &amp; proof</h3>
                  <p>Enter the verified monthly actual and explain how it was measured.</p>
                </div>
              </div>
              <Field label={`Actual value (${row.unit})`} required><input required type="number" step="0.0001" min="-9999999999999" max="9999999999999" value={actual} onChange={event => setActual(event.target.value)} /></Field>
              <Field label="Evidence summary" required hint="Include the source and how you measured this result."><textarea required rows={4} maxLength={2000} value={evidence} onChange={event => setEvidence(event.target.value)} /></Field>
              <Field label="Attach PDF or image proof (optional)" hint="PDF, JPG, PNG or WEBP · max 10 MB each · up to 5 files."><input type="file" multiple accept=".pdf,.jpg,.jpeg,.png,.webp" onChange={event => setFiles(Array.from(event.target.files || []).slice(0, 5))} /></Field>
              {files.length > 0 && <ul style={{ margin: '0 0 12px', paddingLeft: 18, fontSize: 12.5 }}>{files.map((file, idx) => <li key={`${file.name}-${idx}`}>{file.name} ({Math.max(1, Math.round(file.size / 1024))} KB)</li>)}</ul>}
              <Field label="Evidence link (optional)"><input type="url" maxLength={1000} value={url} onChange={event => setUrl(event.target.value)} /></Field>
            </div>
          </>}
          {kind === 'review' && <>
            <p className="monthly-kpi-note">Target <strong>{format(row.target, row.unit)}</strong> · Actual <strong>{format(row.actual, row.unit)}</strong> · Gap <strong>{gapText(row.gap, row.unit)}</strong></p>
            {row.source_document && <p className="monthly-kpi-note" style={{ whiteSpace: 'pre-line' }}><strong>Source document for evaluation</strong><br />{row.source_document}</p>}
            {row.history?.[0] && <Submission item={row.history[0]} unit={row.unit} />}
            <div className="person-form-section">
              <div className="person-form-section-head">
                <span className="person-form-step">01</span>
                <div>
                  <h3>Reviewer decision</h3>
                  <p>Approve the submitted result or send it back with correction notes.</p>
                </div>
              </div>
              <Field label="Decision" required><select value={decision} onChange={event => setDecision(event.target.value)}><option value="approved">Approve result</option><option value="needs_correction">Request correction</option></select></Field>
              <Field label="Review note" required={decision === 'needs_correction'}><textarea required={decision === 'needs_correction'} rows={3} maxLength={2000} value={note} onChange={event => setNote(event.target.value)} /></Field>
            </div>
          </>}
        </div>
        <div className="modal-footer"><button className="btn btn-secondary" type="button" onClick={onClose} disabled={busy}>Cancel</button><button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : kind === 'submit' ? (row.self_confirm ? 'Confirm result' : 'Submit for review') : 'Save decision'}</button></div>
      </form>}
  </Modal>;
}

function Submission({ item, unit }) {
  const [status, tone] = statuses[item.status] || [item.status || 'Unknown', 'neutral'];
  const evidenceHref = safeHref(item.evidence_url);
  return <div className="monthly-kpi-submission">
    <div><strong>Attempt {item.attempt} · {format(item.actual, unit)}</strong><span className={`mkpi-status-pill tone-${tone}`}>{status}</span></div>
    <small>Submitted by {item.submitted_by}{item.created_at && ` · ${item.created_at.slice(0, 10)}`}</small>
    {item.evidence && <p>{item.evidence}</p>}
    {evidenceHref && <a href={evidenceHref} target="_blank" rel="noopener noreferrer">Open evidence link ↗</a>}
    {Array.isArray(item.attachments) && item.attachments.length > 0 && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>{item.attachments.map(att => {
      const attHref = safeHref(att.url, { allowRelative: true });
      return attHref ? <a key={att.id} href={attHref} target="_blank" rel="noopener noreferrer">📎 {att.original_name}</a> : null;
    })}</div>}
    {item.reviewed_by && <small>Reviewed by {item.reviewed_by}{item.reviewed_at && ` · ${item.reviewed_at.slice(0, 10)}`}</small>}
    {item.review_note && <p>{item.review_note}</p>}
  </div>;
}
