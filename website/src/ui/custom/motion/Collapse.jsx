import { useEffect, useRef, useState } from 'react';

// Smooth open / close for any block (grid-rows trick, so no fixed heights).
//   <Collapse open={isOpen}>...</Collapse>
// While closing, the content stays mounted until the animation ends, then it is
// unmounted (unmount=true) or just hidden. `clip` keeps overflow hidden after
// opening; leave it false when the content has popovers (date / time pickers).
export default function Collapse({ open, children, duration = 300, clip = false, unmount = true, className = '' }) {
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(open);
  const [settled, setSettled] = useState(open);
  const timer = useRef(null);

  useEffect(() => {
    window.clearTimeout(timer.current);
    if (open) {
      setMounted(true);
      setSettled(false);
      const raf = requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)));
      timer.current = window.setTimeout(() => setSettled(true), duration + 30);
      return () => { cancelAnimationFrame(raf); window.clearTimeout(timer.current); };
    }
    setSettled(false);
    setShown(false);
    timer.current = window.setTimeout(() => setMounted(false), duration + 30);
    return () => window.clearTimeout(timer.current);
  }, [open, duration]);

  if (!mounted && unmount) return null;

  return (
    <div
      aria-hidden={!open}
      inert={!open ? '' : undefined}
      style={{ transitionDuration: `${duration}ms` }}
      className={`grid transition-[grid-template-rows,opacity] ease-out motion-reduce:transition-none ${
        shown ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
      } ${className}`}
    >
      <div className={`min-h-0 ${settled && open && !clip ? 'overflow-visible' : 'overflow-hidden'}`}>
        {children}
      </div>
    </div>
  );
}