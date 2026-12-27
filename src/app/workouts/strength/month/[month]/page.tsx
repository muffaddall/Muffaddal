import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { formatMonth } from "@/lib/format";
import { getAllStrengthData } from "@/lib/strengthDb";
import {
  computePrBadges,
  estimate1RM,
  formatKg,
  formatSet,
  repsOnlyExerciseIds,
  formatShortDate,
  newestFirst,
  sessionTotalKg,
} from "@/lib/strength";
import { EmptyState, PrPill, SessionListItem, StrengthTitle } from "../../components";

export const dynamic = "force-dynamic";

export default async function StrengthMonthPage(props: PageProps<"/workouts/strength/month/[month]">) {
  const { month } = await props.params;
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) notFound();

  const { sessions } = await getAllStrengthData();
  const badges = computePrBadges(sessions);
  const repsOnly = repsOnlyExerciseIds(sessions);
  const monthSessions = newestFirst(sessions.filter((s) => s.date.startsWith(`${month}-`)));
  const monthIds = new Set(monthSessions.map((s) => s.id));
  const monthBadges = badges.filter((b) => monthIds.has(b.sessionId));

  const prCountBySession = new Map<string, number>();
  for (const b of badges) prCountBySession.set(b.sessionId, (prCountBySession.get(b.sessionId) ?? 0) + 1);

  const days = new Set(monthSessions.map((s) => s.date)).size;
  const totalKg = monthSessions.reduce((sum, s) => sum + sessionTotalKg(s), 0);

  // Newest PRs first, grouped as they appear in each workout.
  const sessionOrder = new Map(monthSessions.map((s, i) => [s.id, i]));
  const prList = [...monthBadges].sort((a, b) => (sessionOrder.get(a.sessionId) ?? 0) - (sessionOrder.get(b.sessionId) ?? 0));

  return (
    <div className="pb-10">
      <PageHeader title={<StrengthTitle>{formatMonth(`${month}-01`)}</StrengthTitle>} subtitle="Strength Trainer" />
      <main className="mx-auto max-w-2xl px-4 sm:px-6 flex flex-col gap-6">
        <div className="grid grid-cols-3 gap-3">
          {[
            { label: "Days", value: String(days) },
            { label: "Total lifted", value: formatKg(totalKg) },
            { label: "PRs", value: String(monthBadges.length) },
          ].map((stat) => (
            <div key={stat.label} className="rounded-2xl bg-[var(--color-surface)] border border-white/8 p-3 text-center">
              <p className="text-xs font-bold uppercase tracking-wide mb-1" style={{ color: "var(--color-fitness)" }}>
                {stat.label}
              </p>
              <p className="font-display text-2xl leading-tight break-words">{stat.value}</p>
            </div>
          ))}
        </div>

        <section>
          <h2 className="font-display text-2xl tracking-wide leading-none mb-3" style={{ color: "var(--color-positive)" }}>
            PRs this month
          </h2>
          {prList.length === 0 ? (
            <EmptyState title="No PRs this month">Beat a previous best and it&apos;ll show up here.</EmptyState>
          ) : (
            <div className="rounded-2xl bg-[var(--color-surface)] border border-white/8 divide-y divide-white/8">
              {prList.map((b) => (
                <Link
                  key={`${b.setId}-${b.type}`}
                  href={`/workouts/strength/session/${b.sessionId}`}
                  className="flex items-center justify-between gap-3 px-4 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold truncate">{b.exerciseName}</p>
                    <p className="text-xs text-white/50">
                      {formatShortDate(b.sessionDate)} · {formatSet(b.set, repsOnly.has(b.exerciseId))}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-sm tabular-nums">
                      {b.type === "1rm"
                        ? formatKg(Math.round(estimate1RM(b.weightKg, b.reps)))
                        : b.type === "reps"
                          ? `${b.value} rep${b.value === 1 ? "" : "s"}`
                          : formatKg(b.value)}
                    </span>
                    <PrPill type={b.type} />
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>

        <section>
          <h2 className="font-display text-2xl tracking-wide leading-none mb-3" style={{ color: "var(--color-fitness)" }}>
            Workouts
          </h2>
          {monthSessions.length === 0 ? (
            <EmptyState title="No workouts this month" />
          ) : (
            <div className="flex flex-col gap-3">
              {monthSessions.map((s) => (
                <SessionListItem key={s.id} session={s} prCount={prCountBySession.get(s.id) ?? 0} />
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
