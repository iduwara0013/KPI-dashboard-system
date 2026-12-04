import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity, ArrowDownToLine, Building2, CalendarDays, ClipboardList,
  LoaderCircle, Pencil, Plus, Search, ShieldCheck, Trash2, User, Users, X,
} from 'lucide-react';
import { request } from '../../services/api.js';
import { Avatar, Empty, ErrorBox } from '../../components/ui.jsx';
import './audit-log.css';

const ACTION_TITLES = {
  'plan.created': 'Created performance plan',
  'plan.updated': 'Updated performance plan',
  'plan.published': 'Published performance plan',
  'plan.cloned': 'Cloned performance plan',
  'plan.removed': 'Removed performance plan',
  'plan.imported': 'Imported performance plan',
  'user.created': 'Added person',
  'user.updated': 'Updated person',
  'user.removed': 'Removed person',
  'department.created': 'Created department',
  'department.updated': 'Updated department',
  'department.removed': 'Removed department',
  'department.reporting_updated': 'Updated reporting structure',
  'department.workflow_access_updated': 'Updated workflow access',
  'access_matrix.updated': 'Updated access matrix',
  'appraisal.frozen': 'Froze quarterly appraisal snapshot',
  'password.changed': 'Changed password',
  'passwords.initialized': 'Initialized employee passwords',
  'employees.replaced': 'Imported employee directory',
  'source_document.uploaded': 'Uploaded evaluation document',
  'source_document.deleted': 'Removed evaluation document',
  'kpi.delegated': 'Delegated KPI work',
  'kpi.forwarded': 'Forwarded KPI work',
  'kpi_alignment.synced': 'Synced KPI alignment',
  'kpi_alignment.deleted': 'Removed KPI alignment',
  'workspace.initialized': 'Initialized workspace',
};

const CATEGORY_LABELS = {
  plans: 'Plans & KPIs',
  people: 'People',
  departments: 'Departments',
  access: 'Access & Reporting',
  work: 'Work & Docs',
};

const KIND_LABELS = {
  created: 'Created',
  updated: 'Updated',
  removed: 'Removed',
  access: 'Security / Access',
};

const RANGE_OPTIONS = [
  ['all', 'All time'],
  ['today', 'Today'],
  ['7d', 'Last 7 days'],
  ['30d', 'Last 30 days'],
  ['90d', 'Last 90 days'],
  ['custom', 'Custom dates'],
];

function parseDate(raw) {
  if (!raw) return null;
  const iso = raw.includes('T') ? raw : `${raw.replace(' ', 'T')}${raw.includes('Z') ? '' : 'Z'}`;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

function dayKey(date) {
  if (!date) return 'unknown';
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function dayHeading(date) {
  if (!date) return 'Earlier';
  const now = new Date();
  const today = dayKey(now);
  const yesterdayDate = new Date(now);
  yesterdayDate.setDate(now.getDate() - 1);
  const key = dayKey(date);
  if (key === today) return 'Today';
  if (key === dayKey(yesterdayDate)) return 'Yesterday';
  return date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

function relativeTime(date) {
  if (!date) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (diffSec < 60) return 'Just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

function describeAction(action = '') {
  const raw = String(action || '');
  const lower = raw.toLowerCase();

  let category = 'work';
  if (lower.startsWith('plan.') || lower.startsWith('kpi') || lower.startsWith('appraisal.')) category = 'plans';
  else if (lower.startsWith('access_matrix') || lower.includes('reporting') || lower.includes('workflow_access') || lower.startsWith('password')) category = 'access';
  else if (lower.startsWith('department.')) category = 'departments';
  else if (lower.startsWith('user.') || lower.startsWith('profile.') || lower.startsWith('employees.')) category = 'people';

  let kind = 'updated';
  if (lower.includes('removed') || lower.includes('deleted') || lower.includes('cancelled') || lower.includes('cancel')) kind = 'removed';
  else if (category === 'access') kind = 'access';
  else if (lower.includes('created') || lower.includes('cloned') || lower.includes('uploaded') || lower.includes('added') || lower.includes('initialized') || lower.includes('imported') || lower.includes('published') || lower.includes('frozen')) kind = 'created';

  const title = ACTION_TITLES[lower] || raw
    .replace(/[._-]+/g, ' ')
    .replace(/\b\w/g, ch => ch.toUpperCase())
    || 'Recorded update';

  return { title, category, kind };
}

function ActionIcon({ kind, category }) {
  if (kind === 'removed') return <Trash2 size={17} />;
  if (kind === 'access') return <ShieldCheck size={17} />;
  if (kind === 'created') {
    if (category === 'departments') return <Building2 size={17} />;
    if (category === 'people') return <Users size={17} />;
    if (category === 'plans') return <ClipboardList size={17} />;
    return <Plus size={17} />;
  }
  return <Pencil size={16} />;
}

export default function AuditLogView({ data, onNotify }) {
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [range, setRange] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [kindFilter, setKindFilter] = useState('all');
  const [actorFilter, setActorFilter] = useState('all');

  const [rawItems, setRawItems] = useState(() => data.activity || []);
  const [actors, setActors] = useState(() => [...new Set((data.activity || []).map(e => e.actor_name || 'System'))].sort());
  const [totalAll, setTotalAll] = useState(() => (data.activity || []).length);
  const [totalMatching, setTotalMatching] = useState(() => (data.activity || []).length);
  const [hasMore, setHasMore] = useState(false);
  const [nextBeforeId, setNextBeforeId] = useState(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState(null);
  const requestSeq = useRef(0);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query.trim()), 260);
    return () => clearTimeout(t);
  }, [query]);

  function buildParams(extra = {}) {
    const params = new URLSearchParams();
    params.set('range', range);
    if (range === 'custom') {
      if (fromDate) params.set('from', fromDate);
      if (toDate) params.set('to', toDate);
    }
    if (debouncedQuery) params.set('q', debouncedQuery);
    if (actorFilter !== 'all') params.set('actor', actorFilter);
    Object.entries(extra).forEach(([k, v]) => {
      if (v != null && v !== '') params.set(k, String(v));
    });
    return params.toString();
  }

  useEffect(() => {
    const seq = ++requestSeq.current;
    setLoading(true);
    setError(null);
    request(`/admin/activity?${buildParams({ limit: 60 })}`)
      .then(result => {
        if (seq !== requestSeq.current) return;
        setRawItems(result.items || []);
        setTotalAll(result.total_all ?? 0);
        setTotalMatching(result.total_matching ?? 0);
        setHasMore(Boolean(result.has_more));
        setNextBeforeId(result.next_before_id ?? null);
        if (Array.isArray(result.actors)) setActors(result.actors);
      })
      .catch(err => {
        if (seq === requestSeq.current) setError(err);
      })
      .finally(() => {
        if (seq === requestSeq.current) setLoading(false);
      });
  }, [range, fromDate, toDate, debouncedQuery, actorFilter]);

  async function loadOlder() {
    if (!hasMore || !nextBeforeId || loadingMore) return;
    const seq = requestSeq.current;
    setLoadingMore(true);
    setError(null);
    try {
      const result = await request(`/admin/activity?${buildParams({ limit: 60, before_id: nextBeforeId })}`);
      if (seq !== requestSeq.current) return;
      setRawItems(prev => {
        const seen = new Set(prev.map(i => i.id));
        return [...prev, ...(result.items || []).filter(i => !seen.has(i.id))];
      });
      setHasMore(Boolean(result.has_more));
      setNextBeforeId(result.next_before_id ?? null);
    } catch (err) {
      if (seq === requestSeq.current) setError(err);
    } finally {
      if (seq === requestSeq.current) setLoadingMore(false);
    }
  }

  const avatarByName = useMemo(() => {
    const map = new Map();
    (data.users || []).forEach(u => {
      if (u.name && u.avatar_url) map.set(u.name.toLowerCase(), u.avatar_url);
    });
    return map;
  }, [data.users]);

  const enrich = list => list.map(item => {
    const meta = describeAction(item.action);
    const date = parseDate(item.created_at);
    const actor = item.actor_name || 'System';
    return {
      ...item,
      ...meta,
      actor,
      avatarUrl: avatarByName.get(actor.toLowerCase()) || null,
      date,
      dayKey: dayKey(date),
      dayLabel: dayHeading(date),
    };
  });

  const entries = useMemo(() => enrich(rawItems), [rawItems, avatarByName]);

  const stats = useMemo(() => {
    const today = dayKey(new Date());
    let todayCount = 0;
    let created = 0;
    let updated = 0;
    let removed = 0;
    entries.forEach(e => {
      if (e.dayKey === today) todayCount += 1;
      if (e.kind === 'created') created += 1;
      else if (e.kind === 'removed') removed += 1;
      else updated += 1;
    });
    return { loaded: entries.length, todayCount, created, updated, removed };
  }, [entries]);

  const applyClientFilters = list => list.filter(e => {
    if (categoryFilter !== 'all' && e.category !== categoryFilter) return false;
    if (kindFilter !== 'all' && e.kind !== kindFilter) return false;
    return true;
  });

  const filtered = useMemo(() => applyClientFilters(entries), [entries, categoryFilter, kindFilter]);

  const groupedByDay = useMemo(() => {
    const groups = [];
    const indexByKey = new Map();
    filtered.forEach(entry => {
      if (!indexByKey.has(entry.dayKey)) {
        indexByKey.set(entry.dayKey, groups.length);
        groups.push({ key: entry.dayKey, label: entry.dayLabel, items: [] });
      }
      groups[indexByKey.get(entry.dayKey)].items.push(entry);
    });
    return groups;
  }, [filtered]);

  const hasFilters = Boolean(query.trim()) || range !== 'all' || categoryFilter !== 'all' || kindFilter !== 'all' || actorFilter !== 'all';

  function resetFilters() {
    setQuery('');
    setDebouncedQuery('');
    setRange('all');
    setFromDate('');
    setToDate('');
    setCategoryFilter('all');
    setKindFilter('all');
    setActorFilter('all');
  }

  async function exportCsv() {
    setExporting(true);
    setError(null);
    try {
      let rowsSource = filtered;
      if (hasMore) {
        const full = await request(`/admin/activity?${buildParams({ limit: 5000 })}`);
        rowsSource = applyClientFilters(enrich(full.items || []));
      }
      const safe = value => {
        let text = String(value ?? '');
        if (/^\s*[=+@-]|^[\t\r\n]/.test(text)) text = `'${text}`;
        return `"${text.replaceAll('"', '""')}"`;
      };
      const rows = [
        ['Timestamp', 'Action', 'Category', 'Event Type', 'Subject', 'Performed By'],
        ...rowsSource.map(e => [
          e.date ? e.date.toLocaleString('en-GB') : e.created_at,
          e.title,
          CATEGORY_LABELS[e.category] || e.category,
          KIND_LABELS[e.kind] || e.kind,
          e.subject,
          e.actor,
        ]),
      ];
      const blob = new Blob(['\uFEFF' + rows.map(r => r.map(safe).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `cpstl-audit-log-${range}-${dayKey(new Date())}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      onNotify?.(`Exported ${rowsSource.length.toLocaleString()} audit log records to CSV.`);
    } catch (err) {
      setError(err);
    } finally {
      setExporting(false);
    }
  }

  const remaining = Math.max(0, totalMatching - rawItems.length);

  return (
    <div className="audit-view">
      {/* Executive CPSTL Hero Banner */}
      <section className="audit-hero" aria-label="Audit log header">
        <div className="audit-hero-copy">
          <div className="people-dir-eyebrow">
            <Activity size={13} /> Compliance &amp; All-Time Activity History
          </div>
          <h1>Audit Log</h1>
          <div className="people-dir-metrics">
            <span className="people-dir-metric">{totalAll.toLocaleString()} All-Time Events</span>
            {stats.todayCount > 0 && (
              <span className="people-dir-metric">
                <span className="people-dir-metric-dot is-blue" /> {stats.todayCount} Today
              </span>
            )}
            <span className="people-dir-metric">
              <span className="people-dir-metric-dot is-green" /> {stats.created} Created
            </span>
            <span className="people-dir-metric">
              <span className="people-dir-metric-dot is-purple" /> {stats.updated} Updated
            </span>
            {stats.removed > 0 && (
              <span className="people-dir-metric">
                <span className="people-dir-metric-dot is-red" /> {stats.removed} Removed
              </span>
            )}
          </div>
        </div>

        <div className="audit-hero-actions">
          <button
            type="button"
            className="bento-hero-btn"
            disabled={!filtered.length || exporting}
            onClick={exportCsv}
          >
            {exporting ? <LoaderCircle size={15} className="spin" /> : <ArrowDownToLine size={15} />}
            {exporting ? 'Exporting…' : 'Export CSV'}
          </button>
        </div>
      </section>

      {/* Main Timeline Card */}
      <section className="people-dir-card">
        <div className="people-dir-toolbar">
          <div className="people-dir-toolbar-row">
            <div className="people-dir-search">
              <Search size={16} className="people-dir-search-icon" aria-hidden="true" />
              <input
                type="search"
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Search all-time logs by Plan ID, person, department, or action…"
                aria-label="Search audit log"
              />
              {query && (
                <button type="button" className="people-dir-search-clear" aria-label="Clear search" onClick={() => setQuery('')}>
                  <X size={14} />
                </button>
              )}
            </div>

            <div className="people-dir-segmented" role="group" aria-label="Category filter">
              {[
                ['all', 'All'],
                ['plans', 'Plans'],
                ['people', 'People'],
                ['departments', 'Departments'],
                ['access', 'Access'],
                ['work', 'Work'],
              ].map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={categoryFilter === id ? 'is-active' : ''}
                  onClick={() => setCategoryFilter(id)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="people-dir-toolbar-row">
            <label className="people-dir-select">
              <CalendarDays size={14} aria-hidden="true" />
              <select aria-label="Filter by date range" value={range} onChange={e => setRange(e.target.value)}>
                {RANGE_OPTIONS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>
            </label>

            {range === 'custom' && (
              <div className="audit-date-range">
                <label className="people-dir-select">
                  <span>From</span>
                  <input type="date" aria-label="From date" value={fromDate} onChange={e => setFromDate(e.target.value)} />
                </label>
                <label className="people-dir-select">
                  <span>To</span>
                  <input type="date" aria-label="To date" value={toDate} onChange={e => setToDate(e.target.value)} />
                </label>
              </div>
            )}

            <label className="people-dir-select">
              <Activity size={14} aria-hidden="true" />
              <select aria-label="Filter by event type" value={kindFilter} onChange={e => setKindFilter(e.target.value)}>
                <option value="all">All actions</option>
                <option value="created">Created / Added</option>
                <option value="updated">Updated</option>
                <option value="removed">Removed / Deleted</option>
                <option value="access">Access &amp; Security</option>
              </select>
            </label>

            <label className="people-dir-select">
              <User size={14} aria-hidden="true" />
              <select aria-label="Filter by actor" value={actorFilter} onChange={e => setActorFilter(e.target.value)}>
                <option value="all">All actors ({actors.length})</option>
                {actors.map(name => <option key={name} value={name}>{name}</option>)}
              </select>
            </label>

            {hasFilters && (
              <button type="button" className="people-dir-reset" onClick={resetFilters}>
                Reset filters
              </button>
            )}
          </div>
        </div>

        {error && <div className="matrix-error-wrap"><ErrorBox error={error} /></div>}

        {/* Grouped Vertical Timeline */}
        {loading && !rawItems.length ? (
          <div className="content-loading"><LoaderCircle className="spin" /><p>Loading audit history…</p></div>
        ) : !groupedByDay.length ? (
          <Empty
            icon={Activity}
            title={hasFilters ? 'No matching audit events' : 'Your history starts here'}
            text={hasFilters ? 'Try widening the date range or clearing a filter.' : 'Changes to plans, people, departments, and access will appear here.'}
            action={hasFilters ? <button type="button" className="btn btn-secondary" onClick={resetFilters}>Reset filters</button> : null}
          />
        ) : (
          <div className={`audit-timeline-wrap ${loading ? 'is-refreshing' : ''}`}>
            {groupedByDay.map(group => (
              <div className="audit-day-group" key={group.key}>
                <div className="audit-day-header">
                  <span className="audit-day-pill">
                    <CalendarDays size={13} />
                    {group.label}
                    <span className="audit-day-count">· {group.items.length}</span>
                  </span>
                  <span className="audit-day-line" aria-hidden="true" />
                </div>

                <div className="audit-rail">
                  {group.items.map(item => (
                    <article className="audit-entry" key={item.id}>
                      <span className={`audit-node is-${item.kind}`} aria-hidden="true" />
                      <div className="audit-entry-left">
                        <span className={`audit-icon is-${item.kind}`}>
                          <ActionIcon kind={item.kind} category={item.category} />
                        </span>
                        <div className="audit-copy">
                          <div className="audit-copy-top">
                            <strong>{item.title}</strong>
                            <span className={`audit-badge is-${item.kind}`}>{KIND_LABELS[item.kind]}</span>
                            <span className="audit-cat-tag">{CATEGORY_LABELS[item.category]}</span>
                          </div>
                          {item.subject && <p className="audit-subject">{item.subject}</p>}
                          <div className="audit-actor">
                            <Avatar name={item.actor} src={item.avatarUrl} small />
                            <span>{item.actor}</span>
                          </div>
                        </div>
                      </div>
                      <div className="audit-time">
                        <time dateTime={item.created_at}>
                          {item.date
                            ? item.date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
                            : item.created_at}
                        </time>
                        <small>{relativeTime(item.date)}</small>
                      </div>
                    </article>
                  ))}
                </div>
              </div>
            ))}

            {hasMore && (
              <div className="audit-load-more">
                <button type="button" className="btn btn-secondary" disabled={loadingMore} onClick={loadOlder}>
                  {loadingMore ? <LoaderCircle size={15} className="spin" /> : <Activity size={15} />}
                  {loadingMore ? 'Loading older logs…' : `Load older logs${remaining ? ` (${remaining.toLocaleString()} more)` : ''}`}
                </button>
              </div>
            )}
          </div>
        )}

        <div className="people-dir-footer">
          <span>
            Showing {filtered.length.toLocaleString()} of {totalMatching.toLocaleString()} matching event{totalMatching === 1 ? '' : 's'}
            {totalMatching !== totalAll ? ` (${totalAll.toLocaleString()} all-time total)` : ' (all-time)'}
          </span>
        </div>
      </section>
    </div>
  );
}
