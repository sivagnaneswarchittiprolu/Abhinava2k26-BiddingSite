import { useEffect } from 'react';
import { Check, X } from 'lucide-react';

/**
 * Full-screen hammer-drop SOLD celebration overlay.
 * - Shows a bespoke SVG gavel swinging down onto a sounding block
 * - Fires a shockwave ring and slams the SOLD stamp on impact
 * - Highlights "Awarded to your team" when isWinner === true
 */
export default function SoldHammerOverlay({ lot, isWinner = false, onClose, durationMs = 4600 }) {
  useEffect(() => {
    if (!lot) return undefined;
    const t = setTimeout(() => onClose?.(), durationMs);
    const onKey = (e) => {
      if (e.key === 'Escape' || e.key === 'Enter') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener('keydown', onKey);
    };
  }, [lot, onClose, durationMs]);

  if (!lot || lot.status !== 'SOLD') return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#090a0c]/88 backdrop-blur-md p-6 cursor-pointer select-none"
      role="dialog"
      aria-live="assertive"
    >
      {/* Subtle brass impact flash */}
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
          onClick={onClose}
          className="absolute right-4 top-4 p-1.5 rounded-lg text-subtle hover:text-ink hover:bg-well transition"
          aria-label="Close"
        >
          <X className="h-4 w-4" />
        </button>

        {/* Gavel + Sounding Block Stage */}
        <div className="relative mx-auto flex h-36 w-52 items-end justify-center">
          {/* Expanding impact shockwave */}
          <div
            className={`pointer-events-none absolute bottom-5 left-1/2 -ml-10 h-10 w-20 rounded-full border-2 animate-shockwave ${
              isWinner ? 'border-signal-green' : 'border-brass'
            }`}
          />

          {/* Sounding Block */}
          <svg
            width="180"
            height="130"
            viewBox="0 0 180 130"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className="overflow-visible"
          >
            {/* Base block */}
            <rect x="44" y="102" width="66" height="12" rx="4" fill="#2A2E35" />
            <rect x="34" y="112" width="86" height="10" rx="4" fill="#1D2026" stroke="rgba(255,255,255,0.12)" />
            <rect x="52" y="100" width="50" height="3" rx="1.5" fill={isWinner ? '#22C55E' : '#E5A93C'} />

            {/* Swinging Gavel */}
            <g className="animate-gavel-swing">
              {/* Handle */}
              <rect
                x="80"
                y="68"
                width="82"
                height="11"
                rx="5.5"
                transform="rotate(24 80 68)"
                fill="#8C6239"
              />
              {/* Brass grip ring */}
              <rect
                x="130"
                y="90"
                width="10"
                height="12"
                rx="2"
                transform="rotate(24 130 90)"
                fill="#E5A93C"
              />
              {/* Gavel Head */}
              <g transform="rotate(24 76 62)">
                <rect x="54" y="34" width="44" height="28" rx="6" fill="#B6804A" />
                <rect x="50" y="32" width="10" height="32" rx="3" fill="#E5A93C" />
                <rect x="92" y="32" width="10" height="32" rx="3" fill="#E5A93C" />
                <rect x="64" y="34" width="24" height="4" rx="2" fill="rgba(255,255,255,0.22)" />
              </g>
            </g>
          </svg>

          {/* Slammed SOLD Stamp */}
          <div className="pointer-events-none absolute right-0 top-1 animate-stamp-slam">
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

        {/* Winning Details (reveal right after impact) */}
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
