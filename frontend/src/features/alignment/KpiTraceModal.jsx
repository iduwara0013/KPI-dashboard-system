import { useEffect, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, FileDown, GitBranch, LoaderCircle, ShieldAlert } from 'lucide-react';
import { Empty, ErrorBox, Modal } from '../../components/ui.jsx';
import { request } from '../../services/api.js';
import './alignment.css';

const scoreTone = value => (Number(value) >= 90 ? 'is-high' : Number(value) >= 60 ? 'is-mid' : 'is-low');

function TraceNode({ node, depth = 0, collapsed, onToggle, onScorecard }) {
  const hasChildren = Array.isArray(node.children) && node.children.length > 0;
  const isOpen = !collapsed.has(node.id);
  const tone = scoreTone(node.confirmed_progress);
  const typeLabel = node.node_type === 'kpi' ? 'KPI' : node.node_type === 'activity' ? 'ACTIVITY' : 'TASK';

  return (
    <div className="trace-tree-node" style={{ marginLeft: depth === 0 ? 0 : 4 }}>
      <div className="trace-node-header">
        <div className="trace-node-left">
          {hasChildren ? (
            <button
              type="button"
              className="trace-toggle-btn"
              aria-label={isOpen ? 'Collapse branch' : 'Expand branch'}
              onClick={() => onToggle(node.id)}
            >
              {isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
            </button>
          ) : (
            <span className="trace-toggle-btn" aria-hidden="true">·</span>
          )}
          <div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', marginBottom: 2 }}>
              <span className="alignment-chip">{typeLabel}</span>
              {node.category && <span className="alignment-chip">{node.category}</span>}
              {depth > 0 && <span className="alignment-chip">{node.weight_pct}% share</span>}
              {node.due_date && <span className="alignment-chip">Due {node.due_date}</span>}
            </div>
            <div className="trace-node-title">{node.title}</div>
            <div className="trace-node-sub">
              <strong>{node.owner?.name}</strong>
              {node.owner?.employee_number ? ` (EPF ${node.owner.employee_number})` : ''}
              {node.owner?.designation ? ` · ${node.owner.designation}` : ''}
              {node.reviewer_name ? ` · Reviewer: ${node.reviewer_name}` : ''}
              {onScorecard && node.owner?.id && (
                <>
                  {' · '}
                  <button
                    type="button"
                    className="text-button"
                    style={{ display: 'inline-flex', padding: 0, fontSize: 12 }}
                    onClick={() => onScorecard({ id: node.owner.id, name: node.owner.name })}
                  >
                    <FileDown size={12} />Scorecard
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
        <div className="trace-node-score">
          <span className={`trace-score-val ${tone}`}>{node.confirmed_progress}%</span>
          <div className="trace-bar">
            <i className={tone} style={{ width: `${Math.min(100, Math.max(0, Number(node.confirmed_progress || 0)))}%` }} />
          </div>
          <small style={{ color: '#64748b', fontSize: 11 }}>Reported {node.reported_progress}%</small>
        </div>
      </div>

      {node.bottlenecks?.length > 0 && (
        <div className="trace-badges">
          {node.bottlenecks.map((b, idx) => (
            <span key={`${b.code}-${idx}`} className={`trace-badge trace-badge--${b.severity || 'medium'}`} title={b.detail}>
              <AlertTriangle size={12} />
              {b.label}
              {b.detail ? ` — ${b.detail}` : ''}
            </span>
          ))}
        </div>
      )}

      {hasChildren && isOpen && (
        <div className="trace-children">
          {node.children.map(child => (
            <TraceNode
              key={child.id}
              node={child}
              depth={depth + 1}
              collapsed={collapsed}
              onToggle={onToggle}
              onScorecard={onScorecard}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export default function KpiTraceModal({ planId, kpiCode, title, onClose, onScorecard }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [data, setData] = useState(null);
  const [collapsed, setCollapsed] = useState(new Set());

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    request(`/kpi-alignments/trace?plan_id=${encodeURIComponent(planId)}&kpi_code=${encodeURIComponent(kpiCode)}`)
      .then(result => {
        if (active) setData(result);
      })
      .catch(err => {
        if (active) setError(err);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [planId, kpiCode]);

  function toggle(id) {
    setCollapsed(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function collectIds(node, acc = []) {
    if (!node) return acc;
    if (node.children?.length) {
      acc.push(node.id);
      for (const child of node.children) collectIds(child, acc);
    }
    return acc;
  }

  return (
    <Modal
      className="trace-modal"
      icon={GitBranch}
      title="KPI Root-Cause Trace & Bottleneck Inspector"
      subtitle={data?.tree ? `${data.tree.owner?.name} · ${data.tree.department_name} · ${data.year}` : (title || kpiCode)}
      onClose={onClose}
    >
      <div className="modal-body">
        <ErrorBox error={error} />
        {loading ? (
          <div className="content-loading"><LoaderCircle className="spin" /><p>Tracing KPI performance down to root tasks…</p></div>
        ) : data?.tree ? (
          <>
            {data.root_causes?.length > 0 && (
              <section className="trace-root-causes">
                <h4><ShieldAlert size={15} />Top Bottlenecks Impacting This KPI ({data.root_causes.length})</h4>
                <div className="trace-cause-list">
                  {data.root_causes.slice(0, 5).map((cause, idx) => (
                    <div className="trace-cause-item" key={`${cause.code}-${idx}`}>
                      <div>
                        <strong>{cause.person_name}{cause.person_epf ? ` (${cause.person_epf})` : ''}</strong>
                        <span> · {cause.item_title}</span>
                        <small>{cause.label} — {cause.detail}</small>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span className={`trace-badge trace-badge--${cause.severity || 'medium'}`}>
                          -{cause.impact_loss_pct}% KPI impact
                        </span>
                        {onScorecard && cause.person_id && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-small"
                            onClick={() => onScorecard({ id: cause.person_id, name: cause.person_name })}
                          >
                            <FileDown size={13} />PDF
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <small style={{ color: '#64748b' }}>Drill down from top KPI through linked team KPIs and tasks</small>
              <div style={{ display: 'flex', gap: 10 }}>
                <button type="button" className="text-button" onClick={() => setCollapsed(new Set())}>Expand all</button>
                <button type="button" className="text-button" onClick={() => setCollapsed(new Set(collectIds(data.tree)))}>Collapse all</button>
              </div>
            </div>

            <TraceNode node={data.tree} collapsed={collapsed} onToggle={toggle} onScorecard={onScorecard} />
          </>
        ) : (
          <Empty icon={GitBranch} title="No trace data available" text="Publish a performance plan to inspect KPI rollups." />
        )}
      </div>
      <div className="modal-footer">
        <button type="button" className="btn btn-secondary" onClick={onClose}>Close</button>
      </div>
    </Modal>
  );
}
