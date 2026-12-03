import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, XCircle, X } from 'lucide-react';

// Floating error / warning messages with a cross button. Each one closes itself after 5 s
// (hovering pauses the timer). Rendered in a portal on <body> with a very high z-index,
// so it is above the drawer, the date / time popovers and the product picker.
//
//   const { notices, push, dismiss } = useNotices();
//   push({ type: 'error' | 'warning', message: 'Something went wrong' });
//   <FloatingNotices notices={notices} onDismiss={dismiss} />
export const NOTICE_MS = 5000;

export function useNotices() {
  const [notices, setNotices] = useState([]);
  const counter = useRef(0);

  const push = useCallback(({ type = 'error', message }) => {
    if (!message) return;
    counter.current += 1;
    const id = counter.current;
    // the same message again replaces the old one (and restarts its 5 s)
    setNotices((list) => [...list.filter((n) => n.message !== message), { id, type, message }].slice(-4));
  }, []);
  const dismiss = useCallback((id) => setNotices((list) => list.filter((n) => n.id !== id)), []);

  return { notices, push, dismiss };
}

const CSS = `
@keyframes notice-in { from { opacity: 0; transform: translateY(-10px) scale(.98); } to { opacity: 1; transform: none; } }
@keyframes notice-bar { from { transform: scaleX(1); } to { transform: scaleX(0); } }
@media (prefers-reduced-motion: reduce) { .notice-in, .notice-bar { animation: none !important; } }
`;

function Notice({ notice, onDismiss }) {
  const [paused, setPaused] = useState(false);
  const left = useRef(NOTICE_MS);
  const startedAt = useRef(0);
  const isError = notice.type === 'error';
  const Icon = isError ? XCircle : AlertTriangle;

  useEffect(() => {
    if (paused) return undefined;
    startedAt.current = Date.now();
    const timer = window.setTimeout(() => onDismiss(notice.id), left.current);
    return () => {
      window.clearTimeout(timer);
      left.current = Math.max(0, left.current - (Date.now() - startedAt.current));
    };
  }, [paused, notice.id, onDismiss]);

  return (
    <div
      role={isError ? 'alert' : 'status'}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className={`notice-in pointer-events-auto relative flex w-full items-start gap-3 overflow-hidden rounded-xl border bg-surface p-3 pr-2 shadow-[0_12px_32px_-8px_rgba(0,0,0,0.35)] ${
        isError ? 'border-error/50' : 'border-warning/60'
      }`}
      style={{ animation: 'notice-in 220ms ease-out' }}
    >
      <span className={`mt-0.5 shrink-0 ${isError ? 'text-error' : 'text-warning'}`}>
        <Icon size={20} aria-hidden="true" />
      </span>
      <p className="min-w-0 flex-1 break-words py-0.5 text-sm text-text">{notice.message}</p>
      <button
        type="button"
        onClick={() => onDismiss(notice.id)}
        aria-label="Dismiss message"
        className="grid size-8 shrink-0 place-items-center rounded-md text-muted transition-colors hover:bg-surface-alt hover:text-text focus-visible:outline-2 focus-visible:outline-accent"
      >
        <X size={16} aria-hidden="true" />
      </button>
      <span
        aria-hidden="true"
        className={`notice-bar absolute inset-x-0 bottom-0 h-0.5 origin-left ${isError ? 'bg-error' : 'bg-warning'}`}
        style={{ animation: `notice-bar ${NOTICE_MS}ms linear forwards`, animationPlayState: paused ? 'paused' : 'running' }}
      />
    </div>
  );
}

export default function FloatingNotices({ notices, onDismiss }) {
  if (!notices.length) return null;
  return createPortal(
    <div className="pointer-events-none fixed inset-x-0 top-0 z-[1000] flex flex-col items-center gap-2 p-3 pt-[calc(env(safe-area-inset-top)+0.75rem)] sm:items-end sm:p-4">
      <style>{CSS}</style>
      <div className="flex w-full flex-col gap-2 sm:max-w-sm">
        {notices.map((notice) => (
          <Notice key={notice.id} notice={notice} onDismiss={onDismiss} />
        ))}
      </div>
    </div>,
    document.body
  );
}