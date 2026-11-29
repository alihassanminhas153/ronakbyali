/* ==========================================================================
   DELIVERY ART: a delivery truck carrying a parcel, driving towards a location pin.
   - The wheels spin, the road slides by, speed lines flicker, the pin hops, sparkles twinkle.
   - Colours come from your theme (text, bg, surface, accent), so light and dark both work.
   - Reduced motion: no animation, you see the still drawing.
   Class names start with "dl-" so they cannot clash with anything else.
   ========================================================================== */

const SPARKLE = "M0 -12 Q1 -1 12 0 Q1 1 0 12 Q-1 1 -12 0 Q-1 -1 0 -12Z";

const CSS = `
.dl-body { animation: dl-bob 1.1s ease-in-out infinite; }
.dl-wheel { transform-box: fill-box; transform-origin: 50% 50%; animation: dl-spin 0.7s linear infinite; }
.dl-road { animation: dl-road 0.9s linear infinite; }
.dl-speed { animation: dl-speed 1.1s ease-in-out infinite; }
.dl-pin { transform-box: fill-box; transform-origin: 50% 100%; animation: dl-hop 1.8s ease-in-out infinite; }
.dl-spark { transform-box: fill-box; transform-origin: 50% 50%; animation: dl-twinkle 2.6s ease-in-out infinite; }
@keyframes dl-bob { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-2.5px); } }
@keyframes dl-spin { to { transform: rotate(360deg); } }
@keyframes dl-road { to { stroke-dashoffset: 44; } }
@keyframes dl-speed { 0%, 100% { transform: translateX(0); opacity: 0.35; } 50% { transform: translateX(-12px); opacity: 0.9; } }
@keyframes dl-hop { 0%, 60%, 100% { transform: translateY(0) scaleY(1); } 70% { transform: translateY(-9px) scaleY(1.05); } 80% { transform: translateY(0) scaleY(0.94); } 90% { transform: translateY(-3px) scaleY(1); } }
@keyframes dl-twinkle { 0%, 100% { transform: scale(0.35) rotate(0deg); opacity: 0.2; } 50% { transform: scale(1) rotate(45deg); opacity: 1; } }
@media (prefers-reduced-motion: reduce) {
  .dl-body, .dl-wheel, .dl-road, .dl-speed, .dl-pin, .dl-spark { animation: none !important; }
  .dl-spark { opacity: 0.8; transform: scale(0.7); }
}
`;

export default function DeliveryArt({ className = "", decorative = false }) {
  return (
    <svg
      viewBox="0 0 420 270"
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : "A delivery truck carrying a parcel towards a location pin"}
      aria-hidden={decorative ? "true" : undefined}
      className={className}
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <style>{CSS}</style>

      {/* ground + moving road marks */}
      <path d="M14 232 H406" className="stroke-text" strokeWidth="5" />
      <path d="M14 252 H406" className="dl-road stroke-text" strokeWidth="4" strokeDasharray="24 20" opacity="0.5" />

      {/* speed lines behind the truck */}
      <g className="stroke-text" strokeWidth="5" opacity="0.5">
        <path className="dl-speed" d="M34 118 H80" />
        <path className="dl-speed" d="M20 148 H72" style={{ animationDelay: "0.25s" }} />
        <path className="dl-speed" d="M40 178 H88" style={{ animationDelay: "0.5s" }} />
      </g>

      {/* truck body (bobs gently) */}
      <g className="dl-body">
        {/* cargo box */}
        <rect x="104" y="84" width="172" height="108" rx="10" className="fill-surface stroke-text" strokeWidth="5" />
        {/* parcel painted on the side */}
        <rect x="150" y="112" width="60" height="52" rx="5" className="fill-accent-soft stroke-text" strokeWidth="4" />
        <rect x="170" y="112" width="20" height="18" className="fill-accent" />
        <path d="M160 148 H178" className="stroke-text" strokeWidth="3" opacity="0.55" />
        {/* cab */}
        <path d="M276 116 H328 L362 154 V192 H276 Z" className="fill-accent stroke-text" strokeWidth="5" />
        <path d="M290 130 H322 L342 154 H290 Z" className="fill-bg stroke-text" strokeWidth="4" />
        <rect x="353" y="168" width="9" height="12" rx="3" className="fill-bg stroke-text" strokeWidth="3" />
        {/* chassis */}
        <rect x="100" y="190" width="266" height="14" rx="5" className="fill-surface stroke-text" strokeWidth="5" />
      </g>

      {/* wheels */}
      {[160, 320].map((cx) => (
        <g key={cx}>
          <circle cx={cx} cy="210" r="22" className="fill-text" />
          <g className="dl-wheel">
            <circle cx={cx} cy="210" r="11" className="fill-bg" />
            <path d={`M${cx - 8} 210 H${cx + 8} M${cx} 202 V218`} className="stroke-text" strokeWidth="3" />
          </g>
        </g>
      ))}

      {/* destination pin */}
      <g transform="translate(392 134)">
        <g className="dl-pin">
          <path d="M0 0 Q-15 -19 -15 -32 a15 15 0 0 1 30 0 Q15 -19 0 0Z" className="fill-accent stroke-text" strokeWidth="4" />
          <circle cy="-32" r="5.5" className="fill-bg" />
        </g>
      </g>

      {/* sparkles */}
      {[
        { x: 52, y: 66, d: "0s" },
        { x: 236, y: 46, d: "0.9s" },
        { x: 394, y: 60, d: "1.7s" },
      ].map((s) => (
        <g key={s.x} transform={`translate(${s.x} ${s.y})`}>
          <path d={SPARKLE} className="dl-spark fill-accent" style={{ animationDelay: s.d }} />
        </g>
      ))}
    </svg>
  );
}