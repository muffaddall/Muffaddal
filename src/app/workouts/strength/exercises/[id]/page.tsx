import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { shiftDate } from "@/lib/date";
import { getAllStrengthData } from "@/lib/strengthDb";
import {
  badgesBySet,
  computePrBadges,
  displayed1RM,
  estimate1RM,
  exerciseKind,
  exerciseOccurrences,
  formatKg,
  formatSeconds,
  formatSet,
  formatShortDate,
  isWeightedRepSet,
  repsOnlyExerciseIds,
  setLabelColor,
  sessionTitle,
  setLabels,
  setVolume,
  topSet,
  type ExerciseKind,
  type ExerciseOccurrence,
  type StrengthSet,
} from "@/lib/strength";
import { EmptyState, PrPill, StrengthTitle } from "../../components";
import GrowthChart from "./GrowthChart";

export const dynamic = "force-dynamic";

type Record = { title: string; value: string; detail: string; sessionId: string };

function bestBy(
  occurrences: ExerciseOccurrence[],
  include: (s: StrengthSet) => boolean,
  score: (s: StrengthSet) => number,
  tie?: (s: StrengthSet) => number
): { set: StrengthSet; occ: ExerciseOccurrence; value: number } | null {
  let best: { set: StrengthSet; occ: ExerciseOccurrence; value: number } | null = null;
  // Oldest first so the earliest set wins a tie.
  for (const occ of [...occurrences].reverse()) {
    for (const set of occ.sets) {
      if (set.isWarmup || !include(set)) continue;
      const value = score(set);
      if (
        !best ||
        value > best.value + 1e-9 ||
        (tie && Math.abs(value - best.value) <= 1e-9 && tie(set) > tie(best.set))
      ) {
        best = { set, occ, value };
      }
    }
  }
  return best;
}

function formatMetric(value: number, kind: ExerciseKind): string {
  if (kind === "weighted") return formatKg(value);
  if (kind === "bodyweight") return `${value} reps`;
  return formatSeconds(value);
}

function formatChange(delta: number, kind: ExerciseKind): string {
  const sign = delta > 0 ? "+" : delta < 0 ? "−" : "±";
  const abs = Math.abs(delta);
  if (kind === "weighted") return `${sign}${formatKg(abs)}`;
  if (kind === "bodyweight") return `${sign}${abs} reps`;
  return `${sign}${formatSeconds(abs)}`;
}

export default async function StrengthExerciseHistoryPage(props: PageProps<"/workouts/strength/exercises/[id]">) {
  const { id } = await props.params;
  const { exercises, sessions } = await getAllStrengthData();
  const exercise = exercises.find((e) => e.id === id);
  if (!exercise) notFound();

  const occurrences = exerciseOccurrences(sessions, exercise.id); // newest first
  const kind = exerciseKind(occurrences);
  const repsOnly = repsOnlyExerciseIds(sessions).has(exercise.id);
  const setBadges = badgesBySet(computePrBadges(sessions).filter((b) => b.exerciseId === exercise.id));

  const records: Record[] = [];
  const describe = (b: { set: StrengthSet; occ: ExerciseOccurrence }) => `${formatSet(b.set, repsOnly)} · ${formatShortDate(b.occ.session.date)}`;
  if (kind === "weighted") {
    const best1rm = bestBy(occurrences, isWeightedRepSet, (s) => estimate1RM(s.weightKg, s.reps!));
    const bestVol = bestBy(occurrences, isWeightedRepSet, setVolume);
    const heaviest = bestBy(occurrences, isWeightedRepSet, (s) => s.weightKg, (s) => s.reps ?? 0);
    if (best1rm) records.push({ title: "Best 1RM", value: formatKg(Math.round(best1rm.value)), detail: describe(best1rm), sessionId: best1rm.occ.session.id });
    if (bestVol) records.push({ title: "Best set volume", value: formatKg(bestVol.value), detail: describe(bestVol), sessionId: bestVol.occ.session.id });
    if (heaviest) records.push({ title: "Heaviest weight", value: formatKg(heaviest.value), detail: describe(heaviest), sessionId: heaviest.occ.session.id });
  } else if (kind === "bodyweight") {
    const most = bestBy(occurrences, (s) => s.reps !== null, (s) => s.reps ?? 0, (s) => -s.assistKg);
    if (most) records.push({ title: "Most reps", value: `${most.value}`, detail: describe(most), sessionId: most.occ.session.id });
  } else {
    const longest = bestBy(occurrences, (s) => s.durationSec !== null, (s) => s.durationSec ?? 0);
    if (longest) records.push({ title: "Longest time", value: formatSeconds(longest.value), detail: describe(longest), sessionId: longest.occ.session.id });
  }

  // Top set per session, oldest → newest, for the chart and then-vs-now.
  const points = [...occurrences]
    .reverse()
    .map((occ) => ({ occ, top: topSet(occ.sets, kind) }))
    .filter((p): p is { occ: ExerciseOccurrence; top: NonNullable<ReturnType<typeof topSet>> } => p.top !== null);

  const latest = points[points.length - 1];
  let then: (typeof points)[number] | undefined;
  if (latest && points.length > 1) {
    const yearAgo = shiftDate(latest.occ.session.date, -365);
    const candidates = points.filter((p) => p.occ.session.date <= yearAgo);
    then = candidates.length > 0 ? candidates[candidates.length - 1] : points[0];
  }
  const thenLabel = then && latest && then.occ.session.date <= shiftDate(latest.occ.session.date, -365) ? "About a year ago" : "First session";

  return (
    <div className="pb-10">
      <PageHeader title={<StrengthTitle>{exercise.name}</StrengthTitle>} subtitle="Strength Trainer" />
      <main className="mx-auto max-w-2xl px-4 sm:px-6 flex flex-col gap-6">
        {occurrences.length === 0 ? (
          <EmptyState title="Not logged yet">Add this exercise to a workout to start its history.</EmptyState>
        ) : (
          <>
            <section className={`grid gap-3 ${records.length === 3 ? "grid-cols-3" : "grid-cols-1"}`}>
              {records.map((r) => (
                <Link key={r.title} href={`/workouts/strength/session/${r.sessionId}`} className="rounded-2xl bg-[var(--color-surface)] border border-white/8 p-3 text-center">
                  <p className="text-[11px] font-bold uppercase tracking-wide mb-1" style={{ color: "var(--color-positive)" }}>
                    {r.title}
                  </p>
                  <p className="font-display text-2xl leading-tight break-words">{r.value}</p>
                  <p className="text-[11px] text-white/50 mt-1">{r.detail}</p>
                </Link>
              ))}
              {records.length === 0 && <EmptyState title="No records yet">Only warm-up sets logged so far.</EmptyState>}
            </section>

            <section>
              <h2 className="font-display text-2xl tracking-wide leading-none mb-3" style={{ color: "var(--color-fitness)" }}>
                Top set over time
              </h2>
              {points.length < 2 ? (
                <EmptyState title="Not enough data yet">The chart appears after two sessions.</EmptyState>
              ) : (
                <GrowthChart
                  points={points.map((p) => ({ date: p.occ.session.date, value: p.top.value, label: formatSet(p.top.set, repsOnly) }))}
                  unit={kind === "weighted" ? "kg" : kind === "bodyweight" ? "reps" : "s"}
                />
              )}
            </section>

            <section>
              <h2 className="font-display text-2xl tracking-wide leading-none mb-3" style={{ color: "var(--color-fitness)" }}>
                Then vs now
              </h2>
              {!then || !latest ? (
                <EmptyState title="Log it again to compare">You need at least two sessions.</EmptyState>
              ) : (
                <div className="rounded-2xl bg-[var(--color-surface)] border border-white/8 p-4 grid grid-cols-3 items-center text-center gap-2">
                  <div>
                    <p className="text-[11px] uppercase tracking-wide text-white/50">{thenLabel}</p>
                    <p className="font-semibold mt-1">{formatSet(then.top.set, repsOnly)}</p>
                    <p className="text-[11px] text-white/45">{formatShortDate(then.occ.session.date)}</p>
                  </div>
                  <div>
                    <p
                      className="font-display text-2xl"
                      style={{
                        color:
                          latest.top.value > then.top.value
                            ? "var(--color-positive)"
                            : latest.top.value < then.top.value
                              ? "var(--color-negative)"
                              : undefined,
                      }}
                    >
                      {formatChange(latest.top.value - then.top.value, kind)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] uppercase tracking-wide text-white/50">Latest</p>
                    <p className="font-semibold mt-1">{formatSet(latest.top.set, repsOnly)}</p>
                    <p className="text-[11px] text-white/45">{formatShortDate(latest.occ.session.date)}</p>
                  </div>
                </div>
              )}
              {then && latest && (
                <p className="text-xs text-white/45 mt-2 text-center">
                  Top set = {kind === "weighted" ? "heaviest working set" : kind === "bodyweight" ? "most reps in a set" : "longest set"} (
                  {formatMetric(then.top.value, kind)} → {formatMetric(latest.top.value, kind)}).
                </p>
              )}
            </section>

            <section>
              <h2 className="font-display text-2xl tracking-wide leading-none mb-3" style={{ color: "var(--color-fitness)" }}>
                History
              </h2>
              <div className="flex flex-col gap-3">
                {occurrences.map((occ) => {
                  const labels = setLabels(occ.sets);
                  return (
                    <Link
                      key={occ.session.id}
                      href={`/workouts/strength/session/${occ.session.id}`}
                      className="block rounded-2xl bg-[var(--color-surface)] border border-white/8 p-4"
                    >
                      <div className="flex items-baseline justify-between gap-3">
                        <p className="font-semibold">{formatShortDate(occ.session.date)}</p>
                        <p className="text-xs text-white/50 truncate">{sessionTitle(occ.session)}</p>
                      </div>
                      {occ.notes.length > 0 && <p className="text-sm text-white/45">{occ.notes.join(" · ")}</p>}
                      <div className="mt-2 flex flex-col gap-1">
                        {occ.sets.map((set, i) => {
                          const prs = setBadges.get(set.id) ?? [];
                          return (
                            <div key={set.id} className="text-sm">
                              <div className="flex items-center gap-3">
                                <span className="w-6 text-center font-semibold shrink-0" style={{ color: setLabelColor(set) }}>
                                  {labels[i]}
                                </span>
                                <span className={`flex-1 tabular-nums whitespace-nowrap ${set.isWarmup ? "text-white/60" : ""}`}>{formatSet(set, repsOnly)}</span>
                                <span className={`tabular-nums text-right shrink-0 ${set.isWarmup ? "text-white/35" : "text-white/60"}`}>
                                  {displayed1RM(set) ?? ""}
                                </span>
                              </div>
                              {prs.length > 0 && (
                                <div className="flex flex-wrap gap-1 mt-1 pl-9">
                                  {prs.map((t) => (
                                    <PrPill key={t} type={t} />
                                  ))}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </Link>
                  );
                })}
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
