const STYLES = {
  Gold: 'border-[#E5A93C]/45 bg-[#E5A93C]/12 text-[#F2C166]',
  Silver: 'border-slate-300/30 bg-slate-300/10 text-slate-200',
  Bronze: 'border-[#C87D4B]/40 bg-[#C87D4B]/12 text-[#E0A176]',
};

const DOT = {
  Gold: 'bg-[#E5A93C]',
  Silver: 'bg-slate-300',
  Bronze: 'bg-[#C87D4B]',
};

export default function DifficultyBadge({ difficulty = 'Gold', price = null, size = 'sm' }) {
  const key = difficulty === 'Silver' || difficulty === 'Bronze' ? difficulty : 'Gold';
  const pad = size === 'lg' ? 'px-3 py-1 text-xs' : 'px-2 py-0.5 text-[11px]';
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border font-mono font-medium ${pad} ${STYLES[key]}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${DOT[key]}`} />
      {key}
      {price !== null && <span className="opacity-75">· {Number(price).toLocaleString()}</span>}
    </span>
  );
}
