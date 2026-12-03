import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Building2, Crown, Lock, Network, Search, Users, X } from 'lucide-react';
import { Avatar } from '../../components/ui.jsx';
import './overall-reporting.css';

const leadership = [
  { name: 'Mr. D J A S De S. Rajakaruna', title: 'Chairman', className: 'company-chairman', Icon: Crown },
  { name: 'Dr. Mayura Neththikumarage', title: 'Managing Director', className: 'company-md', Icon: Network },
];

export default function OverallReporting({ data, departments, managedDepartmentIds = null, onSelectDepartment }) {
  const canvas = useRef(null);
  const [paths, setPaths] = useState([]);
  const [query, setQuery] = useState('');
  const [hofFilter, setHofFilter] = useState('all');
  const isScoped = Array.isArray(managedDepartmentIds);
  const managedSet = useMemo(() => (isScoped ? new Set(managedDepartmentIds.map(Number)) : null), [isScoped, managedDepartmentIds]);

  const enrichedDepartments = useMemo(() => departments.map(department => {
    const canManage = !managedSet || managedSet.has(Number(department.id));
    const summary = data.department_summaries?.[department.id];
    let memberCount = 0;
    let heads = [];
    if (summary && !canManage) {
      memberCount = summary.member_count ?? 0;
      heads = summary.heads ?? [];
    } else {
      const memberships = data.memberships.filter(member => String(member.department_id) === String(department.id));
      const members = memberships
        .map(member => ({ ...member, user: data.users.find(person => String(person.id) === String(member.user_id)) }))
        .filter(member => member.user?.is_active && !['md', 'dept_admin'].includes(member.user.system_role));
      memberCount = members.length;
      heads = members
        .filter(member => member.responsibility === 'hof' && member.user.system_role === 'member')
        .map(member => ({
          id: member.user.id,
          name: member.user.name,
          title: member.responsibility_title || member.user.designation || 'HOF',
          avatar_url: member.user.avatar_url || null,
        }));
      if (summary && !members.length && summary.member_count > 0) {
        memberCount = summary.member_count;
        heads = summary.heads ?? [];
      }
    }
    return { department, canManage, memberCount, heads };
  }), [departments, managedSet, data.department_summaries, data.memberships, data.users]);

  const visibleDepartments = useMemo(() => {
    const term = query.trim().toLowerCase();
    return enrichedDepartments.filter(({ department, heads }) => {
      if (hofFilter === 'with_hof' && heads.length === 0) return false;
      if (hofFilter === 'needs_hof' && heads.length > 0) return false;
      if (!term) return true;
      const headText = heads.map(h => h.name).join(' ');
      return [department.name, department.code, headText].some(v => String(v || '').toLowerCase().includes(term));
    });
  }, [enrichedDepartments, query, hofFilter]);

  useLayoutEffect(() => {
    const element = canvas.current;
    if (!element) return undefined;
    function measure() {
      const origin = element.getBoundingClientRect();
      const rect = node => {
        const box = node.getBoundingClientRect();
        return { x: box.left - origin.left + box.width / 2, top: box.top - origin.top, bottom: box.bottom - origin.top };
      };
      const chairmanNode = element.querySelector('.company-chairman');
      const mdNode = element.querySelector('.company-md');
      if (!chairmanNode || !mdNode) return;
      const chairman = rect(chairmanNode);
      const md = rect(mdNode);
      const cards = [...element.querySelectorAll('.company-department')].map(rect);
      const next = [`M ${chairman.x} ${chairman.bottom} V ${md.top}`];
      if (cards.length) {
        const branch = Math.min(...cards.map(card => card.top)) - 22;
        // A side rail keeps links out of department cards when the grid wraps.
        next.push(`M ${md.x} ${md.bottom} V ${branch} H 20 V ${Math.max(...cards.map(card => card.top)) - 22}`);
        for (const card of cards) next.push(`M 20 ${card.top - 22} H ${card.x} V ${card.top}`);
      }
      setPaths(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    for (const card of element.querySelectorAll('.company-leader, .company-department')) observer.observe(card);
    return () => observer.disconnect();
  }, [visibleDepartments]);

  const withHofCount = enrichedDepartments.filter(item => item.heads.length > 0).length;
  const needsHofCount = enrichedDepartments.length - withHofCount;

  return <div className="company-overview">
    <div className="company-map-toolbar">
      <div className="people-dir-search company-map-search">
        <Search size={15} className="people-dir-search-icon" aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="Search department, code, or HOF…"
          aria-label="Search company structure"
        />
        {query && (
          <button type="button" className="people-dir-search-clear" aria-label="Clear search" onClick={() => setQuery('')}>
            <X size={14} />
          </button>
        )}
      </div>

      <div className="people-dir-segmented" role="group" aria-label="Filter company structure">
        <button type="button" className={hofFilter === 'all' ? 'is-active' : ''} onClick={() => setHofFilter('all')}>
          All <span className="people-dir-seg-count">{enrichedDepartments.length}</span>
        </button>
        <button type="button" className={hofFilter === 'with_hof' ? 'is-active' : ''} onClick={() => setHofFilter('with_hof')}>
          HOF Connected <span className="people-dir-seg-count">{withHofCount}</span>
        </button>
        <button type="button" className={hofFilter === 'needs_hof' ? 'is-active' : ''} onClick={() => setHofFilter('needs_hof')}>
          Needs HOF <span className="people-dir-seg-count">{needsHofCount}</span>
        </button>
      </div>

      <span className="company-map-hint">
        {isScoped ? 'Select your assigned department to manage reporting' : 'Select any department card to edit reporting'}
      </span>
    </div>

    <div className="company-map" ref={canvas} aria-label="Company hierarchy: Chairman, Managing Director and departments">
      <svg className="company-connectors" aria-hidden="true">{paths.map((path, index) => <path key={index} d={path} />)}</svg>
      <div className="company-leadership">{leadership.map(({ name, title, className, Icon }) => <article key={title} className={`company-leader ${className}`}>
        <span className="company-leader-role"><Icon size={15} />{title}</span>
        <div className="company-leader-person"><Avatar name={name.replace(/^(Mr\.|Dr\.)\s+/, '')} /><strong>{name}</strong></div>
      </article>)}</div>
      <div className="company-departments">{visibleDepartments.map(({ department, canManage, memberCount, heads }) => {
        const accent = department.color || '#c5120c';
        const cardBody = <>
          <span className="company-department-top">
            <span className="company-department-icon" style={{ color: accent, background: `${accent}18` }}><Building2 size={18} /></span>
            <span className="pdir-epf">{department.code}</span>
            {isScoped && canManage && <span className="company-managed-badge">Your department</span>}
            {canManage ? <ArrowUpRight size={17} /> : <Lock size={15} className="company-lock-icon" />}
          </span>
          <strong>{department.name}</strong>
          <span className="company-department-head">
            <span className="company-hof-header">
              <span className="company-hof-label">Head of function</span>
              <span className={`bento-pill ${heads.length ? 'is-green' : 'is-amber'}`}>
                {heads.length ? 'Ready' : 'Needs HOF'}
              </span>
            </span>
            {heads.length ? heads.map(head => <span className="company-hof-person" key={head.id}>
              <Avatar name={head.name} src={head.avatar_url} small />
              <span><strong>{head.name}</strong><small>{head.title}</small></span>
            </span>) : <span className="company-hof-empty">Not assigned</span>}
          </span>
          <span className="company-department-footer">
            <span><Users size={14} />{memberCount.toLocaleString()} people</span>
            {canManage
              ? <span>{isScoped ? 'Manage reporting →' : 'Open reporting →'}</span>
              : <span className="company-locked-label"><Lock size={12} /> Restricted</span>}
          </span>
        </>;

        if (!canManage) {
          return <div key={department.id} className="company-department company-department-locked" style={{ '--dept-accent': accent }} aria-disabled="true" title="Only Super Admin or this department’s admin can manage this department">
            {cardBody}
          </div>;
        }

        return <button type="button" key={department.id} className={`company-department ${isScoped ? 'company-department-managed' : ''}`} style={{ '--dept-accent': accent }} onClick={() => onSelectDepartment(String(department.id))} aria-label={`Open ${department.name} reporting`}>
          {cardBody}
        </button>;
      })}</div>
      {!visibleDepartments.length && (
        <p className="company-no-departments">
          {departments.length ? 'No departments match your current search or filter.' : 'Add an active department from Departments to include it here.'}
        </p>
      )}
    </div>
  </div>;
}
