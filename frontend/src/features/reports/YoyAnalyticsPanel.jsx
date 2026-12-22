import { useEffect, useState } from 'react';
import { AlertTriangle, ArrowDownRight, ArrowUpRight, BarChart3, Building2, CalendarRange, LoaderCircle, Minus, TrendingUp } from 'lucide-react';
import { request } from '../../services/api.js';
import { ErrorBox } from '../../components/ui.jsx';
import './yoy-analytics.css';

const fmt = v => (v === null || v === undefined ? '—' : `${Number(Number(v).toFixed(2))}%`);

function DeltaBadge({ delta }) {
  if (delta === null || delta === undefined) return <span className="yoy-delta is-flat"><Minus size={12} /> N/A</span>;
  const num = Number(delta);
  if (Math.abs(num) < 0.01) return <span className="yoy-delta is-flat"><Minus size={12} /> 0%</span>;
  if (num > 0) return <span className="yoy-delta is-up"><ArrowUpRight size={13} /> +{Number(num.toFixed(2))}%</span>;
  return <span className="yoy-delta is-down"><ArrowDownRight size={13} /> {Number(num.toFixed(2))}%</span>;
}

const BSC_COLORS = {
  Finance: { bar: '#d97706', soft: 'rgba(217, 119, 6, 0.14)' },
  Customer: { bar: '#16a34a', soft: 'rgba(22, 163, 74, 0.14)' },
  'Internal Processes': { bar: '#2563eb', soft: 'rgba(37, 99, 235, 0.14)' },
  'Learning & Growth': { bar: '#9333ea', soft: 'rgba(147, 51, 234, 0.14)' },
};

export default function YoyAnalyticsPanel({ year: initialYear, departmentId = 'all', title = 'Year-over-Year & Department Analytics' }) {
  const [year, setYear] = useState(Number(initialYear) || new Date().getFullYear());
  const [compareYear, setCompareYear] = useState((Number(initialYear) || new Date().getFullYear()) - 1);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    const parsed = Number(initialYear);
    if (parsed >= 2000 && parsed <= 2100) {
      setYear(parsed);
      setCompareYear(parsed - 1);
    }
  }, [initialYear]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({ year: String(year), compare_year: String(compareYear) });
    if (departmentId && departmentId !== 'all') params.set('department_id', String(departmentId));
    request(`/analytics/yoy?${params.toString()}`)
      .then(res => { if (active) setData(res); })
      .catch(err => { if (active) setError(err); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [year, compareYear, departmentId]);

  const yearOptions = [...new Set([year, compareYear, year - 1, ...(data?.years || [])])].sort((a, b) => b - a);
  const summary = data?.summary;
  const departments = data?.departments || [];
  const bscRows = data?.balanced_scorecard || [];

  return (
    <section className="panel yoy-panel" aria-label={title}>
      <div className="yoy-header">
        <div className="yoy-title-block">
          <span className="yoy-icon"><TrendingUp size={18} /></span>
          <div>
            <h2>{title}</h2>
            <p>Compare completion, Balanced Scorecard perspectives, and bottlenecks across performance years.</p>
          </div>
        </div>
        <div className="yoy-controls">
          <label className="yoy-select">
            <CalendarRange size={13} />
            <span>Year</span>
            <select value={year} onChange={e => setYear(Number(e.target.value))}>
              {yearOptions.map(y => <option key={y} value={y}>{y}</option>)}
            </select>
          </label>
          <span className="yoy-vs">vs</span>
          <label className="yoy-select">
            <span>Compare</span>
            <select value={compareYear} onChange={e => setCompareYear(Number(e.target.value))}>
              {yearOptions.map(y => <option key={y} value={y}>{y}</option>)}
            </select>
          </label>
        </div>
      </div>

      <ErrorBox error={error} />

      {loading ? (
        <div className="yoy-loading"><LoaderCircle className="spin" size={18} /> Loading year-over-year analytics…</div>
      ) : data && (
        <>
          {!data.has_compare_data && (
            <div className="yoy-notice">
              No published plans found for <strong>{compareYear}</strong> yet. Comparison deltas will populate automatically once <strong>{compareYear}</strong> plans are published.
            </div>
          )}

          <div className="yoy-kpis">
            <article className="yoy-kpi-card">
              <span className="yoy-kpi-label">{year} Average Score</span>
              <strong>{fmt(summary?.current_avg)}</strong>
              <small>{summary?.completed ?? 0} / {summary?.current_activities ?? 0} activities completed</small>
            </article>
            <article className="yoy-kpi-card">
              <span className="yoy-kpi-label">YoY Change vs {compareYear}</span>
              <div className="yoy-kpi-delta-row"><DeltaBadge delta={summary?.delta} /></div>
              <small>{compareYear} avg: {fmt(summary?.previous_avg)}</small>
            </article>
            <article className="yoy-kpi-card">
              <span className="yoy-kpi-label">Overdue Bottlenecks</span>
              <strong className={summary?.overdue > 0 ? 'is-warn' : ''}>{summary?.overdue ?? 0}</strong>
              <small>{summary?.unassigned ?? 0} unassigned in {year}</small>
            </article>
            <article className="yoy-kpi-card">
              <span className="yoy-kpi-label">Pending Reviews</span>
              <strong>{summary?.pending ?? 0}</strong>
              <small>Awaiting supervisor approval</small>
            </article>
          </div>

          <div className="yoy-grid">
            <div className="yoy-card">
              <h3><Building2 size={15} /> Department Comparison ({year} vs {compareYear})</h3>
              {departments.length === 0 ? (
                <p className="yoy-empty">No departments in this scope.</p>
              ) : (
                <div className="yoy-bars">
                  {departments.map(dept => (
                    <div className="yoy-bar-item" key={dept.id}>
                      <div className="yoy-bar-head">
                        <span className="yoy-bar-name"><strong>{dept.name}</strong> <small>{dept.code}</small></span>
                        <span className="yoy-bar-metrics">
                          <DeltaBadge delta={dept.delta} />
                          <strong>{fmt(dept.current_avg)}</strong>
                        </span>
                      </div>
                      <div className="yoy-bar-track" title={`${year}: ${fmt(dept.current_avg)}`}>
                        <i className="is-current" style={{ width: `${Math.min(100, Math.max(0, dept.current_avg ?? 0))}%` }} />
                      </div>
                      {data.has_compare_data && (
                        <div className="yoy-bar-track is-prev" title={`${compareYear}: ${fmt(dept.previous_avg)}`}>
                          <i className="is-previous" style={{ width: `${Math.min(100, Math.max(0, dept.previous_avg ?? 0))}%` }} />
                        </div>
                      )}
                      <div className="yoy-bar-foot">
                        <span>{dept.completed}/{dept.current_activities} done</span>
                        {dept.overdue > 0 && <span className="yoy-flag"><AlertTriangle size={11} /> {dept.overdue} overdue</span>}
                        {dept.pending > 0 && <span>{dept.pending} pending</span>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="yoy-card">
              <h3><BarChart3 size={15} /> Balanced Scorecard Breakdown</h3>
              <div className="yoy-bars">
                {bscRows.map(row => {
                  const style = BSC_COLORS[row.perspective] || { bar: '#475569', soft: 'rgba(71, 85, 105, 0.14)' };
                  return (
                    <div className="yoy-bar-item" key={row.perspective}>
                      <div className="yoy-bar-head">
                        <span className="yoy-bsc-pill" style={{ background: style.soft, color: style.bar }}>{row.perspective}</span>
                        <span className="yoy-bar-metrics">
                          <DeltaBadge delta={row.delta} />
                          <strong>{fmt(row.current_avg)}</strong>
                        </span>
                      </div>
                      <div className="yoy-bar-track">
                        <i style={{ width: `${Math.min(100, Math.max(0, row.current_avg ?? 0))}%`, background: style.bar }} />
                      </div>
                      <div className="yoy-bar-foot">
                        <span>{row.current_activities} activities in {year}</span>
                        {data.has_compare_data && <span>{compareYear}: {fmt(row.previous_avg)}</span>}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
