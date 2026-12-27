import "server-only";
import {
  compareSessionsChronologically,
  formatSet,
  formatShortDate,
  repsOnlyExerciseIds,
  type StrengthSession,
} from "@/lib/strength";
import type { LastTime, WorkoutDraft } from "./WorkoutForm";

/** For each exercise: what was done the last time before `before` (or ever, for a new workout). */
export function buildLastTime(sessions: StrengthSession[], before: StrengthSession | null): LastTime {
  const ordered = [...sessions]
    .filter((s) => !before || (s.id !== before.id && compareSessionsChronologically(s, before) < 0))
    .sort((a, b) => compareSessionsChronologically(b, a));
  const out: LastTime = {};
  const repsOnly = repsOnlyExerciseIds(sessions);
  for (const session of ordered) {
    for (const ex of session.exercises) {
      if (out[ex.exerciseId]) continue;
      const sets = session.exercises.filter((e) => e.exerciseId === ex.exerciseId).flatMap((e) => e.sets);
      out[ex.exerciseId] = {
        date: formatShortDate(session.date),
        sets: sets.map((s) => ({
          weight: s.weightKg > 0 ? String(s.weightKg) : "",
          reps: s.reps !== null ? String(s.reps) : "",
          seconds: s.durationSec !== null ? String(s.durationSec) : "",
          isWarmup: s.isWarmup,
          assist: s.assistKg > 0 ? String(s.assistKg) : "",
          isDrop: s.isDrop,
          text: `${s.isWarmup ? "W " : s.isDrop ? "D " : ""}${formatSet(s, repsOnly.has(ex.exerciseId))}`,
        })),
      };
    }
  }
  return out;
}

export function draftFromSession(session: StrengthSession): WorkoutDraft {
  return {
    name: session.name,
    label: session.label,
    date: session.date,
    time: session.time ?? "",
    durationMin: session.durationMin !== null ? String(session.durationMin) : "",
    notes: session.notes,
    exercises: session.exercises.map((ex, i) => {
      const prev = session.exercises[i - 1];
      return {
        key: ex.id,
        exerciseId: ex.exerciseId,
        name: ex.exerciseName,
        notes: ex.notes,
        linkedToPrev: i > 0 && ex.supersetGroup !== null && prev?.supersetGroup === ex.supersetGroup,
        timed: ex.sets.length > 0 && ex.sets.every((s) => s.reps === null),
        assisted: ex.sets.some((s) => s.assistKg > 0),
        sets: ex.sets.map((s) => ({
          key: s.id,
          weight: s.weightKg > 0 ? String(s.weightKg) : "",
          reps: s.reps !== null ? String(s.reps) : "",
          seconds: s.durationSec !== null ? String(s.durationSec) : "",
          isWarmup: s.isWarmup,
          assist: s.assistKg > 0 ? String(s.assistKg) : "",
          isDrop: s.isDrop,
        })),
      };
    }),
  };
}

export function emptyDraft(date: string): WorkoutDraft {
  return { name: "", label: "push", date, time: "", durationMin: "", notes: "", exercises: [] };
}
