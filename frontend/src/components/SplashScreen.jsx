import { useEffect, useRef, useState } from 'react';
import '../styles/splash.css';

const SPLASH_KEY = 'cpstl-splash-seen';
const MIN_DURATION_MS = 1850;
const REDUCED_DURATION_MS = 450;
const EXIT_DURATION_MS = 560;

export function shouldShowSplash() {
  try {
    return !window.sessionStorage.getItem(SPLASH_KEY);
  } catch {
    return false;
  }
}

export function markSplashSeen() {
  try {
    window.sessionStorage.setItem(SPLASH_KEY, '1');
  } catch { /* Storage unavailable; splash will not block app boot. */ }
}

export default function SplashScreen({ ready, onDone }) {
  const [phase, setPhase] = useState('connecting');
  const [minElapsed, setMinElapsed] = useState(false);
  const [exiting, setExiting] = useState(false);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  useEffect(() => {
    markSplashSeen();
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      setPhase('ready');
      const timer = setTimeout(() => setMinElapsed(true), REDUCED_DURATION_MS);
      return () => clearTimeout(timer);
    }
    const step1 = setTimeout(() => setPhase('engine'), 680);
    const step2 = setTimeout(() => setPhase('ready'), 1320);
    const done = setTimeout(() => setMinElapsed(true), MIN_DURATION_MS);
    return () => {
      clearTimeout(step1);
      clearTimeout(step2);
      clearTimeout(done);
    };
  }, []);

  useEffect(() => {
    if (!ready || !minElapsed || exiting) return;
    delete document.documentElement.dataset.splash;
    setExiting(true);
  }, [ready, minElapsed, exiting]);

  useEffect(() => {
    if (!exiting) return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const finish = setTimeout(() => {
      delete document.documentElement.dataset.splash;
      doneRef.current?.();
    }, reduced ? 120 : EXIT_DURATION_MS);
    return () => clearTimeout(finish);
  }, [exiting]);

  useEffect(() => {
    function onKeyDown(event) {
      if (event.key === 'Escape' && ready) {
        delete document.documentElement.dataset.splash;
        setExiting(true);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [ready]);

  const year = new Date().getFullYear();
  const statusText = phase === 'ready' && ready
    ? 'Workspace ready'
    : phase === 'engine' || phase === 'ready'
      ? 'Loading KPI engine…'
      : 'Connecting workspace…';

  return (
    <div
      className={`cpstl-splash${exiting ? ' is-exiting' : ''}`}
      role="status"
      aria-live="polite"
      onClick={() => {
        if (ready) {
          delete document.documentElement.dataset.splash;
          setExiting(true);
        }
      }}
    >
      <div className="cpstl-splash-topbar" aria-hidden="true" />
      <div className="cpstl-splash-horizon" aria-hidden="true" />
      <div className="cpstl-splash-pillars" aria-hidden="true">
        <span className="cpstl-splash-pillar p1" />
        <span className="cpstl-splash-pillar p2" />
        <span className="cpstl-splash-pillar p3" />
        <span className="cpstl-splash-pillar p4" />
      </div>

      <div className="cpstl-splash-center">
        <div className="cpstl-splash-ripple-wrap">
          <span className="cpstl-splash-ripple" aria-hidden="true" />
          <span className="cpstl-splash-ripple is-second" aria-hidden="true" />
          <div className="cpstl-splash-logo-shell">
            <img
              className="cpstl-splash-logo"
              src="/cpstl-logo.png"
              alt="CPSTL logo"
              width="84"
              height="84"
            />
          </div>
        </div>
        <p className="cpstl-splash-org">Ceylon Petroleum Storage Terminals Limited</p>
        <h1 className="cpstl-splash-title">CPSTL</h1>
        <p className="cpstl-splash-sub">Performance Management System · {year}</p>
        <div className={`cpstl-splash-status${phase === 'ready' && ready ? ' is-ready' : ''}`}>
          <span className="cpstl-splash-dot" aria-hidden="true" />
          <span>{statusText}</span>
        </div>
      </div>
    </div>
  );
}
