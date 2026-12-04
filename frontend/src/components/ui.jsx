import { useEffect, useId, useRef, useState } from 'react';
import { BarChart3, Users, X } from 'lucide-react';

const initials = (name = '') => name.split(' ').filter(Boolean).slice(0, 2).map(x => x[0]).join('').toUpperCase();

export function Avatar({ name, src = null, index = 0, small = false }) {
  const [failedSrc, setFailedSrc] = useState(null);
  const showImage = Boolean(src) && failedSrc !== src;
  return <span className={`avatar ${small ? 'avatar-small' : ''} ${showImage ? 'avatar-photo' : ''} tone-${index % 5}`}>
    {showImage
      ? <img src={src} alt={name ? `${name} photo` : 'Profile photo'} loading="lazy" onError={() => setFailedSrc(src)} />
      : initials(name)}
  </span>;
}
export function Brand() {
  return <><img className="brand-logo" src="/cpstl-logo.png" alt="CPSTL logo" width="58" height="58" /><span className="brand-copy"><strong>CPSTL</strong><small>Performance Management</small></span></>;
}
export function BootScreen({ message = 'Opening your workspace…' }) {
  return (
    <div className="cpstl-boot" role="status" aria-live="polite">
      <div className="cpstl-boot-card">
        <div className="cpstl-orbit-wrap" aria-hidden="true">
          <span className="cpstl-orbit-glow" />
          <svg className="cpstl-orbit-svg" viewBox="0 0 116 116">
            <circle className="cpstl-orbit-track" cx="58" cy="58" r="52" />
          </svg>
          <svg className="cpstl-orbit-svg cpstl-orbit-svg-outer" viewBox="0 0 116 116">
            <circle className="cpstl-orbit-ring-outer" cx="58" cy="58" r="52" />
          </svg>
          <svg className="cpstl-orbit-svg cpstl-orbit-svg-inner" viewBox="0 0 116 116">
            <circle className="cpstl-orbit-ring-inner" cx="58" cy="58" r="45" />
          </svg>
          <div className="cpstl-boot-logo-shell">
            <img className="cpstl-boot-logo" src="/cpstl-logo.png" alt="CPSTL logo" width="62" height="62" />
          </div>
        </div>
        <p className="cpstl-boot-title">CPSTL</p>
        <p className="cpstl-boot-subtitle">Performance Management System</p>
        <div className="cpstl-boot-bar" aria-hidden="true"><span className="cpstl-boot-shimmer" /></div>
        <p className="cpstl-boot-status">{message}</p>
      </div>
    </div>
  );
}
export function MonthlyKpiLink({ onNavigate }) {
  return <RouteLink className="nav-item" href="/kpi-results" onNavigate={onNavigate}><BarChart3 size={19} /><span>Monthly KPI Results</span></RouteLink>;
}
export function RouteLink({ href, onNavigate, ...props }) {
  function follow(event) {
    if (!onNavigate || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onNavigate();
  }

  return <a {...props} href={href} onClick={follow} />;
}
export function Badge({ children, tone = 'neutral' }) { return <span className={`badge badge-${tone}`}>{children}</span>; }
export function InfoDetails({ title = 'How this works', children }) {
  return <details className="info-details"><summary>{title}</summary><div className="info-details-body">{children}</div></details>;
}
export function Empty({ icon: Icon = Users, title, text, action }) {
  return <div className="empty"><Icon size={30} /><h3>{title}</h3><p>{text}</p>{action}</div>;
}
export function ErrorBox({ error }) {
  if (!error) return null;
  const messages = error.errors ? Object.values(error.errors).flat() : [];
  return <div className="error-box" role="alert">{messages.length ? <ul>{messages.map((m, i) => <li key={i}>{m}</li>)}</ul> : error.message || String(error)}</div>;
}
export function Field({ label, children, hint, error, required }) {
  return <label className="field"><span>{label}{required && <span className="required"> *</span>}</span>{children}{error ? <small className="field-error" role="alert">{error}</small> : hint && <small>{hint}</small>}</label>;
}

let openModalCount = 0;

export function Modal({ title, subtitle, onClose, children, className = '', backdropClassName = '', icon: Icon }) {
  const dialogRef = useRef();
  const onCloseRef = useRef(onClose);
  const titleId = useId();
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);
  useEffect(() => {
    const previous = document.activeElement;
    openModalCount += 1;
    document.body.style.overflow = 'hidden';
    const focusables = () => [...(dialogRef.current?.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]') || [])].filter(x => x.getClientRects().length);
    focusables()[0]?.focus();
    function keydown(e) {
      if (e.key === 'Escape') onCloseRef.current?.();
      if (e.key === 'Tab') { const nodes = focusables(); const first = nodes[0], last = nodes.at(-1); if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); } }
    }
    document.addEventListener('keydown', keydown);
    return () => {
      openModalCount = Math.max(0, openModalCount - 1);
      if (openModalCount === 0) document.body.style.overflow = '';
      document.removeEventListener('keydown', keydown);
      previous?.focus();
    };
  }, []);
  return <div className={`modal-backdrop ${backdropClassName}`.trim()} onMouseDown={e => { if (e.target === e.currentTarget) onCloseRef.current?.(); }}><section className={`modal ${className}`} ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId}><div className="modal-header"><div><h2 id={titleId}>{Icon && <span className="modal-title-icon"><Icon size={22} /></span>}{title}</h2><p>{subtitle}</p></div><button className="icon-button" type="button" aria-label="Close dialog" onClick={() => onCloseRef.current?.()}><X size={21} /></button></div>{children}</section></div>;
}

