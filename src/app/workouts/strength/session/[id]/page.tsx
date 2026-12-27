import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { formatMonth } from "@/lib/format";
import { getAllStrengthData } from "@/lib/strengthDb";
import {
  SUPERSET_COLORS,
  badgesBySet,
  computePrBadges,
  displayed1RM,
  formatDuration,
  formatFullDate,
  formatKg,
  formatSet,
  formatTime12h,
  repsOnlyExerciseIds,
  sessionTitle,
  sessionTotalKg,
  setLabelColor,
  setLabels,
  type PrType,
  type StrengthSessionExercise,
} from "@/lib/strength";
import { LabelChip, PrPill, StrengthTitle } from "../../components";
import DeleteWorkoutButton from "./DeleteWorkoutButton";

export const dynamic = "force-dynamic";

export default async function StrengthSessionPage(props: PageProps<"/workouts/strength/session/[id]">) {
  const { id } = await props.params;
  const { sessions } = await getAllStrengthData();
  const session = sessions.find((s) => s.id === id);
  if (!session) notFound();

  const badges = computePrBadges(sessions);
  const sessionBadges = badges.filter((b) => b.sessionId === session.id);
  const setBadges = badgesBySet(sessionBadges);
  const repsOnly = repsOnlyExerciseIds(sessions);
  const time = formatTime12h(session.time);
  const duration = formatDuration(session.durationMin);
  const month = session.date.slice(0, 7);

  // Consecutive exercises sharing a superset number are drawn as one block.
  const blocks: { group: number | null; exercises: StrengthSessionExercise[] }[] = [];
  for (const ex of session.exercises) {
    const last = blocks[blocks.length - 1];
    if (last && ex.supersetGroup !== null && last.group === ex.supersetGroup) last.exercises.push(ex);
    else blocks.push({ group: ex.supersetGroup, exercises: [ex] });
  }
  const groupColor = new Map<number, string>();
  for (const b of blocks) {
    if (b.group !== null && b.exercises.length > 1 && !groupColor.has(b.group)) {
      groupColor.set(b.group, SUPERSET_COLORS[groupColor.size % SUPERSET_COLORS.length]);
    }
  }

  return (
    <div className="pb-10">
      <PageHeader
        title={<StrengthTitle>Workout</StrengthTitle>}
        subtitle="Strength Trainer"
      />
      <main className="mx-auto max-w-2xl px-4 sm:px-6 flex flex-col gap-4">
        <Link href={`/workouts/strength/month/${month}`} className="text-sm text-white/55 -mb-1">
          ← {formatMonth(`${month}-01`)}
        </Link>
        <section className="rounded-2xl bg-[var(--color-surface)] border border-white/8 p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-xl font-bold break-words">{sessionTitle(session)}</h2>
              <div className="mt-1.5">
                <LabelChip label={session.label} />
              </div>
              <p className="text-sm text-white/55 mt-2">
                {time ? `${time} · ` : ""}
                {formatFullDate(session.date)}
              </p>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2 mt-4 pt-4 border-t border-white/8 text-center">
            <div>
              <p className="text-[11px] uppercase tracking-wide text-white/50">Duration</p>
              <p className="font-semibold mt-0.5">{duration ?? "—"}</p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wide text-white/50">Total</p>
              <p className="font-semibold mt-0.5">{formatKg(sessionTotalKg(session))}</p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wide text-white/50">PRs</p>
              <p className="font-semibold mt-0.5" style={{ color: sessionBadges.length ? "var(--color-positive)" : undefined }}>
                {sessionBadges.length}
              </p>
            </div>
          </div>
          {session.notes && <p className="text-sm text-white/60 mt-4 whitespace-pre-wrap">{session.notes}</p>}
        </section>

        {session.exercises.length === 0 ? (
          <p className="text-sm text-center text-white/55">No exercises logged in this workout.</p>
        ) : (
          blocks.map((block, bi) => {
            const color = block.group !== null ? groupColor.get(block.group) : undefined;
            return (
              <div key={bi} className="flex gap-2">
                {color && <div className="w-1 rounded-full shrink-0" style={{ background: color }} aria-label="Superset" />}
                <div className="flex-1 min-w-0 flex flex-col gap-3">
                  {color && (
                    <p className="text-[11px] font-bold uppercase tracking-wide -mb-1" style={{ color }}>
                      Superset
                    </p>
                  )}
                  {block.exercises.map((ex) => (
                    <ExerciseCard key={ex.id} ex={ex} setBadges={setBadges} repsOnly={repsOnly.has(ex.exerciseId)} />
                  ))}
                </div>
              </div>
            );
          })
        )}

        <div className="grid grid-cols-2 gap-3 mt-2">
          <Link
            href={`/workouts/strength/session/${session.id}/edit`}
            className="rounded-xl py-3 text-center font-semibold border border-[var(--color-border)] bg-[var(--color-surface)]"
          >
            Edit
          </Link>
          <DeleteWorkoutButton id={session.id} redirectTo={`/workouts/strength/month/${month}`} />
        </div>
      </main>
    </div>
  );
}

function ExerciseCard({
  ex,
  setBadges,
  repsOnly,
}: {
  ex: StrengthSessionExercise;
  setBadges: Map<string, PrType[]>;
  repsOnly: boolean;
}) {
  const labels = setLabels(ex.sets);
  return (
    <section className="rounded-2xl bg-[var(--color-surface)] border border-white/8 p-4">
      <div className="flex items-baseline justify-between gap-3">
        <Link href={`/workouts/strength/exercises/${ex.exerciseId}`} className="font-bold break-words">
          {ex.exerciseName}
        </Link>
        <span className="text-[11px] font-bold uppercase tracking-wide text-white/45 shrink-0">1RM</span>
      </div>
      {ex.notes && <p className="text-sm text-white/45 mt-0.5 break-words">{ex.notes}</p>}
      {ex.sets.length === 0 ? (
        <p className="text-sm text-white/45 mt-2">No sets.</p>
      ) : (
        <div className="mt-2 flex flex-col">
          {ex.sets.map((set, i) => {
            const prs = setBadges.get(set.id) ?? [];
            const e1rm = displayed1RM(set);
            return (
              <div key={set.id} className="py-1.5">
                <div className="flex items-center gap-3">
                  <span
                    className="w-6 text-center font-semibold tabular-nums shrink-0"
                    style={{ color: setLabelColor(set) }}
                  >
                    {labels[i]}
                  </span>
                  <span className={`flex-1 tabular-nums ${set.isWarmup ? "text-white/60" : ""}`}>{formatSet(set, repsOnly)}</span>
                  <span className={`tabular-nums shrink-0 ${set.isWarmup ? "text-white/35" : "text-white/70"}`}>{e1rm ?? ""}</span>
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
      )}
    </section>
  );
}
