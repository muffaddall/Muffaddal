import Link from "next/link";
import {
  PR_TYPE_LABELS,
  STRENGTH_LABEL_NAMES,
  formatDuration,
  formatKg,
  formatShortDate,
  sessionTitle,
  sessionTotalKg,
  type PrType,
  type StrengthSession,
} from "@/lib/strength";

/** Page title sized so it fits beside the header buttons on a phone. */
export function StrengthTitle({ children }: { children: React.ReactNode }) {
  return <span className="block text-3xl sm:text-5xl break-words">{children}</span>;
}

export function LabelChip({ label }: { label: StrengthSession["label"] }) {
  return (
    <span
      className="inline-block rounded-full px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide"
      style={{ background: "rgba(129,140,248,0.18)", color: "var(--color-fitness)" }}
    >
      {STRENGTH_LABEL_NAMES[label]}
    </span>
  );
}

export function PrPill({ type }: { type: PrType }) {
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none"
      style={{ background: "rgba(52,211,153,0.16)", color: "var(--color-positive)" }}
    >
      <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
        <path d="M7 3h10v2h3v3a5 5 0 0 1-4.6 5A5 5 0 0 1 13 15.9V18h3v3H8v-3h3v-2.1A5 5 0 0 1 8.6 13 5 5 0 0 1 4 8V5h3V3Zm0 4H6v1a3 3 0 0 0 1.2 2.4A6.9 6.9 0 0 1 7 9V7Zm10 0v2c0 .5 0 1-.2 1.4A3 3 0 0 0 18 8V7h-1Z" />
      </svg>
      {PR_TYPE_LABELS[type]}
    </span>
  );
}

export function SessionListItem({ session, prCount }: { session: StrengthSession; prCount: number }) {
  const duration = formatDuration(session.durationMin);
  const exCount = session.exercises.length;
  return (
    <Link
      href={`/workouts/strength/session/${session.id}`}
      className="block rounded-2xl bg-[var(--color-surface)] border border-white/8 p-4 active:scale-[0.99] transition-transform"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-bold truncate">{sessionTitle(session)}</p>
          <div className="flex items-center gap-2 mt-1 flex-wrap">
            <LabelChip label={session.label} />
            <span className="text-xs text-white/55">{formatShortDate(session.date)}</span>
            {duration && <span className="text-xs text-white/55">· {duration}</span>}
          </div>
        </div>
        <div className="text-right shrink-0">
          <p className="font-display text-xl leading-none">{formatKg(sessionTotalKg(session))}</p>
          <p className="text-xs text-white/50 mt-1">
            {exCount} exercise{exCount === 1 ? "" : "s"}
            {prCount > 0 ? ` · ${prCount} PR${prCount === 1 ? "" : "s"}` : ""}
          </p>
        </div>
      </div>
    </Link>
  );
}

export function EmptyState({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-[var(--color-border)] p-6 text-center">
      <p className="font-semibold mb-1">{title}</p>
      {children && <p className="text-sm text-[var(--color-fg-dim)]">{children}</p>}
    </div>
  );
}
