import { useEffect, useRef } from 'react';
import { Check, X } from 'lucide-react';

/**
 * Full-screen hammer-drop SOLD celebration overlay.
 * Uses a single unified SVG gavel group so head and handle NEVER separate,
 * and stores onClose in a ref so parent timer:sync re-renders NEVER reset auto-dismiss.
 */
export default function SoldHammerOverlay({ lot, isWinner = false, onClose, durationMs = 3400 }) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const lotKey = lot?.status === 'SOLD' ? `${lot.problemId}-${lot.winningBid}` : null;

  useEffect(() => {
    if (!lotKey) return undefined;
    const t = setTimeout(() => onCloseRef.current?.(), durationMs);
    const onKey = (e) => {
      if (e.key === 'Escape' || e.key === 'Enter') onCloseRef.current?.();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener('keydown', onKey);
    };
  }, [lotKey, durationMs]);

  if (!lot || lot.status !== 'SOLD') return null;

  const accentColor = isWinner ? '#22C55E' : '#E5A93C';

  return (
    <div
      onClick={() => onCloseRef.current?.()}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#090a0c]/88 backdrop-blur-md p-6 cursor-pointer select-none"
      role="dialog"
      aria-live="assertive"
    >
      {/* Subtle impact flash */}
      <div
        className={`pointer-events-none fixed inset-0 animate-impact-flash ${
          isWinner ? 'bg-signal-green' : 'bg-brass'
        }`}
      />

      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-lg rounded-2xl border border-lineStrong bg-surface p-8 sm:p-10 text-center space-y-6 animate-overlay-reveal shadow-2xl"
      >
        <button
          onClick={() => onCloseRef.current?.()}
          className="absolute right-4 top-4 p-1.5 rounded-lg text-subtle hover:text-ink hover:bg-well transition"
          aria-label="Close"
        >
          <X className="h-4 w-4" />
        </button>

        {/* Gavel + Sounding Block Stage */}
        <div className="relative mx-auto flex h-40 w-60 items-end justify-center">
          {/* Expanding shockwave ring aligned to strike point */}
          <div
            className={`pointer-events-none absolute bottom-[22px] left-[42px] h-9 w-20 rounded-full border-2 animate-shockwave ${
              isWinner ? 'border-signal-green' : 'border-brass'
            }`}
          />

          <svg
            width="220"
            height="145"
            viewBox="0 0 220 145"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className="overflow-visible"
          >
            {/* Sounding Block (top striking plate sits at y = 112) */}
            <rect x="42" y="112" width="60" height="3" rx="1.5" fill={accentColor} />
            <rect x="34" y="115" width="76" height="12" rx="4" fill="#2A2E35" />
            <rect
              x="24"
              y="126"
              width="96"
              height="11"
              rx="4"
              fill="#1D2026"
              stroke="rgba(255,255,255,0.12)"
            />

            {/* Unified Gavel Group: swings around handle end (174, 88) */}
            {/* At rest (0deg): mallet bottom face sits flat on striking plate y=112 */}
            <g className="animate-gavel-swing-fixed">
              {/* Handle passing straight through the head center */}
              <rect x="58" y="83" width="122" height="10" rx="5" fill="#8C6239" />
              {/* Handle end cap */}
              <rect x="171" y="82" width="10" height="12" rx="4" fill="#6E4B2B" />
              {/* Decorative brass grip collar */}
              <rect x="148" y="82" width="7" height="12" rx="2" fill={accentColor} />
              {/* Decorative brass neck band next to head */}
              <rect x="88" y="82" width="6" height="12" rx="2" fill={accentColor} />

              {/* Vertical cylindrical mallet head rigidly attached to handle (center x=72, y=88) */}
              <rect x="56" y="64" width="32" height="48" rx="5" fill="#B6804A" />
              {/* Top brass rim */}
              <rect x="53" y="61" width="38" height="9" rx="3.5" fill={accentColor} />
              {/* Bottom brass strike face (y=103..112 touches block at y=112!) */}
              <rect x="53" y="103" width="38" height="9" rx="3.5" fill={accentColor} />
              {/* Subtle specular highlight on head */}
              <rect x="61" y="72" width="5" height="29" rx="2.5" fill="rgba(255,255,255,0.22)" />
            </g>
          </svg>

          {/* Slammed SOLD Stamp */}
          <div className="pointer-events-none absolute right-1 top-2 animate-stamp-slam">
            <span
              className={`inline-block rounded-lg border-2 px-3.5 py-1 font-mono text-lg font-bold tracking-[0.22em] uppercase ${
                isWinner
                  ? 'border-signal-green bg-signal-greenDim text-signal-green'
                  : 'border-brass bg-brass-dim text-brass'
              }`}
            >
              Sold
            </span>
          </div>
        </div>

        {/* Winning Details */}
        <div className="space-y-3 animate-details-fade">
          <p className="font-mono text-xs tracking-wider text-subtle uppercase">
            {lot.problemId}
            {lot.setLabel ? ` · ${lot.setLabel}` : ''}
            {lot.difficulty ? ` · ${lot.difficulty}` : ''}
          </p>

          <h2 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-ink">
            {lot.winningTeamName}
          </h2>

          <p className="font-mono text-5xl sm:text-6xl font-semibold tabular-nums text-brass">
            {(lot.winningBid || 0).toLocaleString()}
          </p>

          {(lot.displayName || lot.statement) && (
            <p className="text-xs text-muted line-clamp-2 max-w-md mx-auto pt-1 leading-relaxed">
              {lot.displayName || lot.statement}
            </p>
          )}

          {isWinner && (
            <div className="pt-2 flex justify-center">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-signal-green/40 bg-signal-greenDim px-4 py-1.5 text-xs font-semibold text-signal-green">
                <Check className="h-3.5 w-3.5" /> Awarded — full brief unlocked in Won tab
              </span>
            </div>
          )}

          <p className="pt-2 text-[11px] text-subtle">Click anywhere to dismiss</p>
        </div>
      </div>
    </div>
  );
}
