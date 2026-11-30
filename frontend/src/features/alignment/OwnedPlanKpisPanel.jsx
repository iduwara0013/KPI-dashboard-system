import { useMemo, useState } from 'react';
import { GitBranch, Link2, Target } from 'lucide-react';
import './owned-kpis.css';

function perspectiveTone(category) {
  const value = String(category || '').toLowerCase();
  if (value.includes('financ')) return 'finance';
  if (value.includes('custom') || value.includes('stake')) return 'customer';
  if (value.includes('internal') || value.includes('process') || value.includes('operat')) return 'internal';
  if (value.includes('learn') || value.includes('growth') || value.includes('people')) return 'learning';
  return 'default';
}

function splitMeasures(text) {
  const raw = String(text || '').trim();
  if (!raw) return [];
  // Normalize inline numbered items ("1.Foo 2.Bar") and newline-separated items into clean lines
  const normalized = raw
    .replace(/\r\n?/g, '\n')
    .replace(/([^\n])\s+(?=\d+[.)]\s*[A-Za-z\u0D80-\u0DFF])/g, '$1\n');
  return normalized
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)
    .map(line => line.replace(/^\d+\s*[.)]\s*/, '').replace(/^1(?=[A-Z])/, '').trim());
}

export default function OwnedPlanKpisPanel({ kpis, department, onLinkKpi, onTraceKpi }) {
  const [perspective, setPerspective] = useState('all');

  const perspectives = useMemo(() => {
    const groups = new Map();
    for (const kpi of kpis) {
      const label = String(kpi.category || 'General').trim() || 'General';
      if (!groups.has(label)) groups.set(label, { label, count: 0, weight: 0 });
      const entry = groups.get(label);
      entry.count += 1;
      entry.weight += Number(kpi.weight_pct || 0);
    }
    return [...groups.values()];
  }, [kpis]);

  const activeFilter = perspective !== 'all' && !perspectives.some(p => p.label === perspective) ? 'all' : perspective;
  const visible = activeFilter === 'all'
    ? kpis
    : kpis.filter(kpi => (String(kpi.category || 'General').trim() || 'General') === activeFilter);

  const totalWeight = Number(kpis.reduce((sum, k) => sum + Number(k.weight_pct || 0), 0).toFixed(2));
  const anyCanEdit = kpis.some(k => k.can_edit_alignment);

  if (!kpis.length) return null;

  return (
    <section className="panel owned-kpis-panel">
      <div className="owned-kpis-header">
        <div>
          <h2>
            <Target size={19} />
            My Published Plan KPIs
            <span className="count-label">{kpis.length}</span>
          </h2>
          <p>
            {anyCanEdit
              ? 'Review your KPIs, link team members’ individual KPIs to roll up scores, or trace bottlenecks.'
              : 'Your published KPIs, scorecard weights, live progress, and alignment status.'}
          </p>
        </div>
        <div className="owned-kpis-total-pill">
          <span>Total Plan Weight</span>
          <strong>{totalWeight}%</strong>
        </div>
      </div>

      {perspectives.length > 1 && (
        <div className="owned-kpis-tabs" role="tablist" aria-label="Filter KPIs by Balanced Scorecard perspective">
          <button
            type="button"
            role="tab"
            aria-selected={activeFilter === 'all'}
            className={`owned-kpis-tab ${activeFilter === 'all' ? 'is-active' : ''}`}
            onClick={() => setPerspective('all')}
          >
            All <small>({kpis.length} · {totalWeight}%)</small>
          </button>
          {perspectives.map(p => (
            <button
              key={p.label}
              type="button"
              role="tab"
              aria-selected={activeFilter === p.label}
              className={`owned-kpis-tab ${activeFilter === p.label ? 'is-active' : ''}`}
              onClick={() => setPerspective(p.label)}
            >
              {p.label} <small>({p.count} · {Number(p.weight.toFixed(2))}%)</small>
            </button>
          ))}
        </div>
      )}

      <div className="owned-kpi-list">
        {visible.map(kpi => {
          const tone = perspectiveTone(kpi.category);
          const score = Number(Number(kpi.effective_progress || 0).toFixed(2));
          const scoreClass = score >= 90 ? 'is-high' : score >= 60 ? 'is-mid' : 'is-low';
          const measures = splitMeasures(kpi.kpi_title);
          const sameAsKpa = measures.length === 1 && measures[0].toLowerCase() === String(kpi.kpa_title || '').trim().toLowerCase();

          return (
            <article className={`owned-kpi-card owned-kpi-card--${tone}`} key={`${kpi.plan_id}:${kpi.kpi_code}`}>
              <div className="owned-kpi-main">
                <div className="owned-kpi-topline">
                  <span className="owned-kpi-perspective">{kpi.category || 'General'}</span>
                  <span>{kpi.plan_code}</span>
                  <span>·</span>
                  <span>{kpi.year}</span>
                  <span>·</span>
                  <span>{department(kpi.department_id)}</span>
                </div>

                <h3 className="owned-kpi-kpa-title">{kpi.kpa_title || kpi.kpi_title}</h3>

                {measures.length > 0 && !sameAsKpa && (
                  <div className="owned-kpi-measures-box">
                    <span className="owned-kpi-measures-label">KPI Measures / Key Result Indicators ({measures.length})</span>
                    <ol className="owned-kpi-measures-list">
                      {measures.map((item, idx) => (
                        <li key={idx}>
                          <span className="owned-kpi-measure-num">{idx + 1}</span>
                          <span>{item}</span>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}

                {kpi.aligned_to?.length > 0 && (
                  <div className="aligned-to-pill">
                    <Link2 size={13} />
                    Aligned to: {kpi.aligned_to.map(p => `${p.parent_kpi_title} (${p.parent_owner_name} · ${p.weight_pct}%)`).join(', ')}
                  </div>
                )}
              </div>

              <div className="owned-kpi-side">
                <div className="owned-kpi-metrics">
                  <div className="owned-kpi-weight-row">
                    <span>Plan Weight</span>
                    <strong>{kpi.weight_pct}%</strong>
                  </div>

                  <div className="owned-kpi-score-box">
                    <div className="owned-kpi-score-top">
                      <span>Effective Score</span>
                      <strong className={scoreClass}>{score}%</strong>
                    </div>
                    <div className="owned-kpi-bar">
                      <i className={scoreClass} style={{ width: `${Math.min(100, Math.max(0, score))}%` }} />
                    </div>
                    {kpi.linked_count > 0 && (
                      <div className="owned-kpi-linked-note">
                        Rolled up from <strong>{kpi.linked_count}</strong> linked team KPI{kpi.linked_count === 1 ? '' : 's'}
                      </div>
                    )}
                  </div>
                </div>

                <div className="owned-kpi-actions">
                  {kpi.can_edit_alignment && (
                    <button
                      type="button"
                      className="btn btn-primary btn-small"
                      onClick={() => onLinkKpi(kpi)}
                    >
                      <Link2 size={14} />
                      {kpi.linked_count > 0 ? `Linked (${kpi.linked_count})` : 'Link team KPIs'}
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-secondary btn-small"
                    onClick={() => onTraceKpi(kpi)}
                  >
                    <GitBranch size={14} />
                    Trace progress
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
