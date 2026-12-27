"use server";

import { revalidatePath } from "next/cache";
import {
  createStrengthSession,
  deleteStrengthSession,
  updateStrengthSession,
  type StrengthSaveInput,
} from "@/lib/strengthDb";
import { isStrengthLabel } from "@/lib/strength";

export type StrengthDraftPayload = {
  name: string;
  label: string;
  date: string;
  time: string;
  durationMin: string;
  notes: string;
  exercises: {
    exerciseId: string | null;
    name: string;
    notes: string;
    linkedToPrev: boolean;
    timed: boolean;
    /** Optional so drafts saved before assisted sets existed still load. */
    assisted?: boolean;
    sets: { weight: string; reps: string; seconds: string; isWarmup: boolean; assist?: string; isDrop?: boolean }[];
  }[];
};

export type SaveResult = { error: string } | { id: string };

function parseNum(value: string): number | null {
  const trimmed = value.trim();
  if (trimmed === "") return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : NaN;
}

function validate(payload: StrengthDraftPayload): { error: string } | { input: StrengthSaveInput } {
  if (!isStrengthLabel(payload.label)) return { error: "Pick a label." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(payload.date)) return { error: "Pick a date." };
  const time = payload.time.trim() ? payload.time.trim() : null;
  if (time && !/^\d{2}:\d{2}(:\d{2})?$/.test(time)) return { error: "Time isn't valid." };
  const duration = parseNum(payload.durationMin);
  if (duration !== null && (Number.isNaN(duration) || duration < 0)) return { error: "Duration isn't valid." };
  if (payload.exercises.length === 0) return { error: "Add at least one exercise." };

  // Superset groups: a run of exercises linked to the one before shares a number.
  let group = 0;
  const groups: (number | null)[] = payload.exercises.map(() => null);
  payload.exercises.forEach((ex, i) => {
    const linkedNext = payload.exercises[i + 1]?.linkedToPrev ?? false;
    if (i > 0 && ex.linkedToPrev) groups[i] = groups[i - 1];
    else if (linkedNext) groups[i] = ++group;
  });

  const exercises: StrengthSaveInput["exercises"] = [];
  for (const [i, ex] of payload.exercises.entries()) {
    const name = ex.name.trim();
    if (!name) return { error: `Exercise ${i + 1} needs a name.` };
    if (ex.sets.length === 0) return { error: `${name}: add at least one set.` };
    const sets: StrengthSaveInput["exercises"][number]["sets"] = [];
    for (const [j, s] of ex.sets.entries()) {
      // Assisted exercises enter the assistance instead of a weight.
      const weight = ex.assisted ? 0 : (parseNum(s.weight) ?? 0);
      if (Number.isNaN(weight) || weight < 0) return { error: `${name}, set ${j + 1}: weight isn't valid.` };
      const assist = ex.assisted ? (parseNum(s.assist ?? "") ?? 0) : 0;
      if (Number.isNaN(assist) || assist < 0) return { error: `${name}, set ${j + 1}: assistance isn't valid.` };
      const isWarmup = !!s.isWarmup;
      const isDrop = !isWarmup && !!s.isDrop;
      if (ex.timed) {
        const seconds = parseNum(s.seconds);
        if (seconds === null || Number.isNaN(seconds) || seconds <= 0 || !Number.isInteger(seconds)) {
          return { error: `${name}, set ${j + 1}: enter the time in whole seconds.` };
        }
        sets.push({ weightKg: weight, reps: null, durationSec: seconds, isWarmup, assistKg: assist, isDrop });
      } else {
        const reps = parseNum(s.reps);
        if (reps === null || Number.isNaN(reps) || reps <= 0 || !Number.isInteger(reps)) {
          return { error: `${name}, set ${j + 1}: enter the reps.` };
        }
        sets.push({ weightKg: weight, reps, durationSec: null, isWarmup, assistKg: assist, isDrop });
      }
    }
    exercises.push({
      exerciseId: ex.exerciseId,
      name,
      notes: ex.notes.trim(),
      supersetGroup: groups[i],
      sets,
    });
  }

  return {
    input: {
      name: payload.name.trim(),
      label: payload.label,
      date: payload.date,
      time,
      durationMin: duration,
      notes: payload.notes.trim(),
      exercises,
    },
  };
}

function revalidateStrength() {
  revalidatePath("/workouts/strength", "layout");
}

export async function saveStrengthWorkout(id: string | null, payload: StrengthDraftPayload): Promise<SaveResult> {
  const checked = validate(payload);
  if ("error" in checked) return checked;
  try {
    let sessionId = id;
    if (id) await updateStrengthSession(id, checked.input);
    else sessionId = await createStrengthSession(checked.input);
    revalidateStrength();
    return { id: sessionId! };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Couldn't save the workout." };
  }
}

export async function removeStrengthWorkout(id: string): Promise<{ error: string } | undefined> {
  try {
    await deleteStrengthSession(id);
    revalidateStrength();
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Couldn't delete the workout." };
  }
}
