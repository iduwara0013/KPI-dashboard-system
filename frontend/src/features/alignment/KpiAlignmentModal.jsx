import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Link2, LoaderCircle, Search, SplitSquareHorizontal, Unlink } from 'lucide-react';
import { Empty, ErrorBox, Modal } from '../../components/ui.jsx';
import { request } from '../../services/api.js';
import './alignment.css';

const childKeyOf = item => `${item.child_plan_id}:${item.child_kpi_code}`;
const round2 = value => Number(Number(value || 0).toFixed(2));

export default function KpiAlignmentModal({ planId, kpiCode, title, onClose, onSaved }) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [data, setData] = useState(null);
  const [query, setQuery] = useState('');
  const [onlySameCategory, setOnlySameCategory] = useState(false);
  const [parentOwnPct, setParentOwnPct] = useState(0);
  const [selected, setSelected] = useState({});
  const [confirmUnlink, setConfirmUnlink] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    request(`/kpi-alignments/workspace?plan_id=${encodeURIComponent(planId)}&kpi_code=${encodeURIComponent(kpiCode)}`)
      .then(result => {
        if (!active) return;
        setData(result);
        setParentOwnPct(round2(Number(result.parent?.parent_own_weight || 0) * 100));
        const init = {};
        for (const link of result.current_links || []) {
          init[childKeyOf(link)] = round2(Number(link.weight || 0) * 100);
        }
        setSelected(init);
      })
      .catch(err => {
        if (active) setError(err);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [planId, kpiCode]);

  const selectedKeys = Object.keys(selected);
  const linksTotalPct = useMemo(
    () => selectedKeys.reduce((sum, key) => sum + (Number(selected[key]) || 0), 0),
    [selected, selectedKeys],
  );
  const grandTotalPct = round2((selectedKeys.length > 0 ? Number(parentOwnPct) || 0 : 0) + linksTotalPct);
  const isTotalValid = selectedKeys.length === 0 || Math.abs(grandTotalPct - 100) <= 0.05;

  const projectedEffective = useMemo(() => {
    if (!data) return 0;
    if (selectedKeys.length === 0) return Number(data.parent?.own_progress || 0);
    const byKey = new Map((data.eligible_children || []).map(item => [childKeyOf(item), item]));
    for (const cur of data.current_links || []) {
      if (!byKey.has(childKeyOf(cur))) byKey.set(childKeyOf(cur), cur);
    }
    let total = ((Number(parentOwnPct) || 0) / 100) * Number(data.parent?.own_progress || 0);
    for (const key of selectedKeys) {
      const child = byKey.get(key);
      total += ((Number(selected[key]) || 0) / 100) * Number(child?.effective_progress || 0);
    }
    return round2(Math.min(100, Math.max(0, total)));
  }, [data, parentOwnPct, selected, selectedKeys]);

  function autoSplitEqual(nextKeys = selectedKeys, ownPct = parentOwnPct) {
    if (nextKeys.length === 0) {
      setSelected({});
      return;
    }
    const targetBasis = Math.max(0, Math.round((100 - (Number(ownPct) || 0)) * 100));
    const base = Math.floor(targetBasis / nextKeys.length);
    const rem = targetBasis - base * nextKeys.length;
    const next = {};
    nextKeys.forEach((key, idx) => {
      next[key] = (base + (idx < rem ? 1 : 0)) / 100;
    });
    setSelected(next);
  }

  function toggleChild(item) {
    const key = childKeyOf(item);
    if (Object.prototype.hasOwnProperty.call(selected, key)) {
      const rest = selectedKeys.filter(k => k !== key);
      autoSplitEqual(rest, rest.length === 0 ? 0 : parentOwnPct);
      if (rest.length === 0) setParentOwnPct(0);
    } else {
      const nextKeys = [...selectedKeys, key];
      autoSplitEqual(nextKeys, parentOwnPct);
    }
  }

  async function save(clearAll = false) {
    if (!data) return;
    setSaving(true);
    setError(null);
    try {
      const links = clearAll
        ? []
        : selectedKeys.map(key => {
            const [cPlanId, ...rest] = key.split(':');
            return {
              child_plan_id: Number(cPlanId),
              child_kpi_code: rest.join(':'),
              weight: Number(((Number(selected[key]) || 0) / 100).toFixed(4)),
            };
          });
      const result = await request('/kpi-alignments/sync', {
        method: 'POST',
        body: {
          parent_plan_id: Number(data.parent.plan_id),
          parent_kpi_code: data.parent.kpi_code,
          parent_own_weight: clearAll || links.length === 0 ? 0 : Number(((Number(parentOwnPct) || 0) / 100).toFixed(4)),
          links,
        },
      });
      await onSaved?.(result.message || 'KPI alignment saved.');
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  }

  const groupedChildren = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = (data?.eligible_children || []).filter(item => {
      if (onlySameCategory && !item.same_category) return false;
      if (!q) return true;
      return [item.owner_name, item.owner_epf, item.child_kpa_title, item.child_kpi_title, item.child_category]
        .some(value => String(value || '').toLowerCase().includes(q));
    });
    const groups = new Map();
    for (const item of list) {
      const gKey = String(item.owner_id);
      if (!groups.has(gKey)) {
        groups.set(gKey, {
          owner_id: item.owner_id,
          owner_name: item.owner_name,
          owner_epf: item.owner_epf,
          owner_designation: item.owner_designation,
          owner_responsibility: item.owner_responsibility,
          items: [],
        });
      }
      groups.get(gKey).items.push(item);
    }
    return [...groups.values()];
  }, [data, onlySameCategory, query]);

  return (
    <Modal
      className="alignment-modal"
      icon={Link2}
      title="Link Team KPIs (Parent-Child Alignment)"
      subtitle={data?.parent ? `${data.parent.owner_name} (${data.parent.owner_epf || 'Supervisor'}) · ${data.parent.category}` : (title || kpiCode)}
      onClose={onClose}
    >
      <div className="modal-body">
        <ErrorBox error={error} />
        {loading ? (
          <div className="content-loading"><LoaderCircle className="spin" /><p>Loading team KPIs…</p></div>
        ) : data && (
          <>
            <div className="alignment-parent-card">
              <div style={{ flex: 1, minWidth: 220 }}>
                <small>{data.parent.plan_code} · {data.parent.kpa_title} ({data.parent.weight_pct}% of plan)</small>
                <h3>{data.parent.kpi_title}</h3>
              </div>
              <div className="alignment-parent-stats">
                <div className="alignment-stat-pill">
                  <span>Own work</span>
                  <strong>{data.parent.own_progress}%</strong>
                </div>
                <div className="alignment-stat-pill">
                  <span>Effective KPI</span>
                  <strong>{projectedEffective}%</strong>
                </div>
              </div>
            </div>

            {data.aligned_to_parents?.length > 0 && (
              <div className="alignment-upward-note">
                <Link2 size={14} />
                <span>
                  This KPI rolls up to:{' '}
                  {data.aligned_to_parents.map(p => `${p.parent_kpi_title} (${p.parent_owner_name} · ${p.weight_pct}%)`).join('; ')}
                </span>
              </div>
            )}

            <div className="alignment-controls">
              <label className="alignment-search">
                <Search size={15} />
                <input
                  placeholder="Search team member, EPF, KPA or KPI…"
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                />
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, cursor: 'pointer' }}>
                <input type="checkbox" checked={onlySameCategory} onChange={e => setOnlySameCategory(e.target.checked)} />
                Same perspective only ({data.parent.category})
              </label>
              {data.can_edit && selectedKeys.length > 0 && (
                <div className="alignment-own-blend" title="Optional share reserved for the supervisor's own activities on this KPI">
                  <span>Supervisor own %:</span>
                  <input
                    type="number"
                    min="0"
                    max="99"
                    step="0.5"
                    value={parentOwnPct}
                    onChange={e => setParentOwnPct(e.target.value)}
                  />
                </div>
              )}
            </div>

            {data.can_edit && (
              <div className={`alignment-summary-bar ${isTotalValid ? 'is-valid' : 'is-invalid'}`}>
                <span>
                  <strong>{selectedKeys.length}</strong> subordinate KPI{selectedKeys.length === 1 ? '' : 's'} linked
                  {selectedKeys.length > 0 && <> · Total share: <strong>{grandTotalPct}%</strong> (must equal 100%)</>}
                </span>
                <div style={{ display: 'flex', gap: 8 }}>
                  {selectedKeys.length > 0 && (
                    <button type="button" className="btn btn-secondary btn-small" onClick={() => autoSplitEqual(selectedKeys, parentOwnPct)}>
                      <SplitSquareHorizontal size={14} />Auto-split equally
                    </button>
                  )}
                  {(data.current_links?.length > 0 || selectedKeys.length > 0) && (
                    confirmUnlink ? (
                      <>
                        <button type="button" className="btn btn-primary btn-small" disabled={saving} onClick={() => { setConfirmUnlink(false); save(true); }}>
                          <Unlink size={14} />Confirm unlink all
                        </button>
                        <button type="button" className="btn btn-secondary btn-small" disabled={saving} onClick={() => setConfirmUnlink(false)}>
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button type="button" className="btn btn-secondary btn-small" disabled={saving} onClick={() => setConfirmUnlink(true)}>
                        <Unlink size={14} />Unlink all
                      </button>
                    )
                  )}
                </div>
              </div>
            )}

            {!groupedChildren.length ? (
              <Empty
                icon={Link2}
                title="No eligible subordinate published KPIs"
                text="Publish individual KPI plans for team members reporting to this supervisor in the same year and department, then link their KPIs here."
              />
            ) : (
              groupedChildren.map(group => (
                <section className="alignment-group" key={group.owner_id}>
                  <div className="alignment-group-head">
                    <div>
                      <strong>{group.owner_name}</strong>{' '}
                      <small>{group.owner_epf ? `EPF ${group.owner_epf}` : ''}{group.owner_designation ? ` · ${group.owner_designation}` : ''}</small>
                    </div>
                    <small>{group.items.length} KPI{group.items.length === 1 ? '' : 's'}</small>
                  </div>
                  {group.items.map(item => {
                    const key = childKeyOf(item);
                    const checked = Object.prototype.hasOwnProperty.call(selected, key);
                    return (
                      <div className={`alignment-child-row ${checked ? 'is-selected' : ''}`} key={key}>
                        <label className="alignment-child-main">
                          <input
                            type="checkbox"
                            disabled={!data.can_edit || saving}
                            checked={checked}
                            onChange={() => toggleChild(item)}
                          />
                          <div>
                            <div className="alignment-child-title">{item.child_kpi_title}</div>
                            <div className="alignment-child-meta">
                              <span className={`alignment-chip ${item.same_category ? 'is-match' : ''}`}>{item.child_category}</span>
                              <span>KPA: {item.child_kpa_title}</span>
                              <span>· Plan weight {item.child_weight_pct}%</span>
                              <span>· Live score <strong>{item.effective_progress}%</strong></span>
                            </div>
                          </div>
                        </label>
                        {checked && (
                          <div className="alignment-weight-box">
                            <input
                              type="number"
                              min="0.01"
                              max="100"
                              step="0.5"
                              disabled={!data.can_edit || saving}
                              aria-label={`Contribution % for ${item.owner_name} ${item.child_kpi_code}`}
                              value={selected[key]}
                              onChange={e => setSelected(prev => ({ ...prev, [key]: e.target.value }))}
                            />
                            <span>%</span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </section>
              ))
            )}
          </>
        )}
      </div>
      <div className="modal-footer">
        <button type="button" className="btn btn-secondary" disabled={saving} onClick={onClose}>Close</button>
        {data?.can_edit && (
          <button
            type="button"
            className="btn btn-primary"
            disabled={saving || loading || !isTotalValid}
            onClick={() => save(false)}
          >
            {saving ? <LoaderCircle className="spin" size={16} /> : <CheckCircle2 size={16} />}
            Save alignment
          </button>
        )}
      </div>
    </Modal>
  );
}
