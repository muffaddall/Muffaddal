// Simple SVG line chart of the top set per session (no chart library, same
// approach as CategoryPieChart).
export default function GrowthChart({
  points,
  unit,
}: {
  points: { date: string; value: number; label: string }[];
  unit: string;
}) {
  const width = 600;
  const height = 220;
  const pad = { top: 16, right: 16, bottom: 28, left: 44 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;

  const values = points.map((p) => p.value);
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (min === max) {
    min = Math.max(0, min - 5);
    max = max + 5;
  }
  const span = max - min;
  const lo = Math.max(0, min - span * 0.1);
  const hi = max + span * 0.1;

  // Spaced by real date so long gaps show as gaps.
  const t = points.map((p) => Date.parse(`${p.date}T00:00:00Z`));
  const t0 = t[0];
  const t1 = t[t.length - 1];
  const x = (i: number) => pad.left + (t1 === t0 ? innerW / 2 : ((t[i] - t0) / (t1 - t0)) * innerW);
  const y = (v: number) => pad.top + innerH - ((v - lo) / (hi - lo)) * innerH;

  const path = points.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(" ");
  const ticks = [lo, (lo + hi) / 2, hi];
  const fmtDate = (d: string) =>
    new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "2-digit", timeZone: "UTC" });

  return (
    <div className="rounded-2xl bg-[var(--color-surface)] border border-white/8 p-3">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto" role="img" aria-label={`Top set over time in ${unit}`}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={pad.left} x2={width - pad.right} y1={y(v)} y2={y(v)} stroke="rgba(255,255,255,0.08)" />
            <text x={pad.left - 6} y={y(v) + 4} textAnchor="end" fontSize="12" fill="rgba(255,255,255,0.45)">
              {Math.round(v)}
            </text>
          </g>
        ))}
        <path d={path} fill="none" stroke="var(--color-fitness)" strokeWidth="2.5" strokeLinejoin="round" />
        {points.map((p, i) => (
          <circle key={i} cx={x(i)} cy={y(p.value)} r="4" fill="var(--color-fitness)">
            <title>{`${fmtDate(p.date)}: ${p.label}`}</title>
          </circle>
        ))}
        <text x={pad.left} y={height - 8} fontSize="12" fill="rgba(255,255,255,0.45)">
          {fmtDate(points[0].date)}
        </text>
        <text x={width - pad.right} y={height - 8} textAnchor="end" fontSize="12" fill="rgba(255,255,255,0.45)">
          {fmtDate(points[points.length - 1].date)}
        </text>
      </svg>
      <p className="text-[11px] text-white/40 text-center">Top set per session ({unit})</p>
    </div>
  );
}
