/* ==========================================================================
   NO PHOTO ART: an empty picture frame (sun + mountains) floating above its dashed
   outline, with a little "+" badge. Used when a product has no photos yet.
   - The frame floats, its shadow breathes, the badge pulses, sparkles twinkle.
   - Colours come from your theme (text, bg, surface, accent), so light and dark both work.
   - Reduced motion: no animation, you see the still drawing.
   Class names start with "np-" so they cannot clash with anything else.
   ========================================================================== */

const SPARKLE = "M0 -12 Q1 -1 12 0 Q1 1 0 12 Q-1 1 -12 0 Q-1 -1 0 -12Z";

const CSS = `
.np-frame { animation: np-float 3.4s ease-in-out infinite; }
.np-shadow { transform-box: fill-box; transform-origin: 50% 50%; animation: np-shadow 3.4s ease-in-out infinite; }
.np-badge { transform-box: fill-box; transform-origin: 50% 50%; animation: np-pulse 2.2s ease-in-out infinite; }
.np-sun { transform-box: fill-box; transform-origin: 50% 50%; animation: np-sun 4s ease-in-out infinite; }
.np-spark { transform-box: fill-box; transform-origin: 50% 50%; animation: np-twinkle 2.6s ease-in-out infinite; }
@keyframes np-float { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-8px); } }
@keyframes np-shadow { 0%, 100% { transform: scaleX(1); opacity: 0.16; } 50% { transform: scaleX(0.85); opacity: 0.08; } }
@keyframes np-pulse { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.12); } }
@keyframes np-sun { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.12); } }
@keyframes np-twinkle { 0%, 100% { transform: scale(0.35) rotate(0deg); opacity: 0.2; } 50% { transform: scale(1) rotate(45deg); opacity: 1; } }
@media (prefers-reduced-motion: reduce) {
  .np-frame, .np-shadow, .np-badge, .np-sun, .np-spark { animation: none !important; }
  .np-spark { opacity: 0.8; transform: scale(0.7); }
}
`;

export default function NoPhotoArt({ className = "", decorative = false }) {
  return (
    <svg
      viewBox="0 0 420 270"
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : "An empty picture frame: no photos yet"}
      aria-hidden={decorative ? "true" : undefined}
      className={className}
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <style>{CSS}</style>

      {/* shadow on the ground */}
      <ellipse cx="210" cy="248" rx="84" ry="8" className="np-shadow fill-text" opacity="0.16" />

      {/* dashed outline where the photo will go */}
      <rect x="116" y="42" width="196" height="168" rx="16" className="stroke-text" strokeWidth="3" strokeDasharray="8 10" opacity="0.35" />

      {/* the floating frame */}
      <g className="np-frame">
        <rect x="104" y="54" width="196" height="168" rx="16" className="fill-surface stroke-text" strokeWidth="5" />
        <rect x="120" y="70" width="164" height="136" rx="8" className="fill-bg stroke-text" strokeWidth="3" opacity="0.9" />
        <circle cx="168" cy="108" r="16" className="np-sun fill-accent stroke-text" strokeWidth="4" />
        <path d="M120 206 L172 150 L206 184 L240 132 L284 188 V206 Z" className="fill-accent-soft stroke-text" strokeWidth="4" />
        <path d="M228 150 L240 132 L252 148" className="stroke-text" strokeWidth="3" opacity="0.5" />
      </g>

      {/* "+" badge */}
      <g transform="translate(312 66)">
        <g className="np-badge">
          <circle r="25" className="fill-accent stroke-text" strokeWidth="5" />
          <path d="M0 -10 V10 M-10 0 H10" className="stroke-on-accent" strokeWidth="5" />
        </g>
      </g>

      {/* sparkles */}
      {[
        { x: 70, y: 70, d: "0s" },
        { x: 356, y: 150, d: "0.9s" },
        { x: 60, y: 186, d: "1.7s" },
      ].map((s) => (
        <g key={s.x} transform={`translate(${s.x} ${s.y})`}>
          <path d={SPARKLE} className="np-spark fill-accent" style={{ animationDelay: s.d }} />
        </g>
      ))}
    </svg>
  );
}