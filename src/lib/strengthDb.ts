import "server-only";
import { supabase } from "@/lib/supabase";
import {
  isStrengthLabel,
  type StrengthExercise,
  type StrengthLabel,
  type StrengthSession,
  type StrengthSessionExercise,
  type StrengthSet,
} from "@/lib/strength";

type ExerciseRow = { id: string; name: string };
type SessionRow = {
  id: string;
  name: string;
  label: string;
  date: string;
  time: string | null;
  duration_min: number | string | null;
  notes: string;
  created_at: string;
};
type SessionExerciseRow = {
  id: string;
  session_id: string;
  exercise_id: string;
  position: number;
  notes: string;
  superset_group: number | null;
};
type SetRow = {
  id: string;
  session_exercise_id: string;
  set_order: number;
  weight_kg: number | string;
  reps: number | null;
  duration_sec: number | null;
  is_warmup: boolean;
  assist_kg: number | string | null;
  is_drop: boolean | null;
};

const PAGE = 1000;

/** Supabase returns at most 1000 rows per request, so page through. */
async function fetchAll<T>(
  table: string,
  columns: string,
  filter?: { column: string; values: string[] }
): Promise<T[]> {
  if (filter && filter.values.length === 0) return [];
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    let query = supabase.from(table).select(columns).order("id").range(from, from + PAGE - 1);
    if (filter) query = query.in(filter.column, filter.values);
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as unknown as T[];
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}

export async function getStrengthExercises(): Promise<StrengthExercise[]> {
  const rows = await fetchAll<ExerciseRow>("strength_exercises", "id, name");
  return rows.map((r) => ({ id: r.id, name: r.name })).sort((a, b) => a.name.localeCompare(b.name));
}

/** Every session with its exercises and sets. PRs need the whole history, and it's one person's log. */
export async function getAllStrengthData(): Promise<{
  exercises: StrengthExercise[];
  sessions: StrengthSession[];
}> {
  const [exercises, sessionRows, seRows, setRows] = await Promise.all([
    getStrengthExercises(),
    fetchAll<SessionRow>("strength_sessions", "id, name, label, date, time, duration_min, notes, created_at"),
    fetchAll<SessionExerciseRow>(
      "strength_session_exercises",
      "id, session_id, exercise_id, position, notes, superset_group"
    ),
    fetchAll<SetRow>(
      "strength_sets",
      "id, session_exercise_id, set_order, weight_kg, reps, duration_sec, is_warmup, assist_kg, is_drop"
    ),
  ]);

  const exerciseName = new Map(exercises.map((e) => [e.id, e.name]));

  const setsBySe = new Map<string, StrengthSet[]>();
  for (const r of setRows) {
    const list = setsBySe.get(r.session_exercise_id) ?? [];
    list.push({
      id: r.id,
      setOrder: r.set_order,
      weightKg: Number(r.weight_kg) || 0,
      reps: r.reps,
      durationSec: r.duration_sec,
      isWarmup: r.is_warmup,
      assistKg: Number(r.assist_kg) || 0,
      isDrop: !!r.is_drop,
    });
    setsBySe.set(r.session_exercise_id, list);
  }

  const exBySession = new Map<string, StrengthSessionExercise[]>();
  for (const r of seRows) {
    const list = exBySession.get(r.session_id) ?? [];
    list.push({
      id: r.id,
      exerciseId: r.exercise_id,
      exerciseName: exerciseName.get(r.exercise_id) ?? "Unknown exercise",
      position: r.position,
      notes: r.notes ?? "",
      supersetGroup: r.superset_group,
      sets: (setsBySe.get(r.id) ?? []).sort((a, b) => a.setOrder - b.setOrder || a.id.localeCompare(b.id)),
    });
    exBySession.set(r.session_id, list);
  }

  const sessions: StrengthSession[] = sessionRows.map((r) => ({
    id: r.id,
    name: r.name ?? "",
    label: (isStrengthLabel(r.label) ? r.label : "other") as StrengthLabel,
    date: r.date,
    time: r.time ? r.time.slice(0, 5) : null,
    durationMin: r.duration_min === null || r.duration_min === undefined ? null : Number(r.duration_min),
    notes: r.notes ?? "",
    createdAt: r.created_at,
    exercises: (exBySession.get(r.id) ?? []).sort((a, b) => a.position - b.position || a.id.localeCompare(b.id)),
  }));

  return { exercises, sessions };
}

// ---- Writes ----

export type StrengthSaveInput = {
  name: string;
  label: StrengthLabel;
  date: string;
  time: string | null;
  durationMin: number | null;
  notes: string;
  exercises: {
    exerciseId: string | null; // null = create from name
    name: string;
    notes: string;
    supersetGroup: number | null;
    sets: {
      weightKg: number;
      reps: number | null;
      durationSec: number | null;
      isWarmup: boolean;
      assistKg: number;
      isDrop: boolean;
    }[];
  }[];
};

/** Find an exercise by name (ignoring case) or create it. */
async function resolveExerciseIds(input: StrengthSaveInput): Promise<string[]> {
  const existing = await getStrengthExercises();
  const byLower = new Map(existing.map((e) => [e.name.trim().toLowerCase(), e.id]));
  const ids: string[] = [];
  for (const ex of input.exercises) {
    if (ex.exerciseId && existing.some((e) => e.id === ex.exerciseId)) {
      ids.push(ex.exerciseId);
      continue;
    }
    const key = ex.name.trim().toLowerCase();
    let id = byLower.get(key);
    if (!id) {
      const { data, error } = await supabase
        .from("strength_exercises")
        .insert({ name: ex.name.trim() })
        .select("id")
        .single();
      if (error) {
        // Someone (or Claude) created it in the meantime — look it up again.
        const again = (await getStrengthExercises()).find((e) => e.name.trim().toLowerCase() === key);
        if (!again) throw new Error(error.message);
        id = again.id;
      } else {
        id = (data as { id: string }).id;
      }
      byLower.set(key, id);
    }
    ids.push(id);
  }
  return ids;
}

/** Inserts the exercises + sets for a session; returns the new session_exercise ids. Cleans up after itself on failure. */
async function insertChildren(sessionId: string, input: StrengthSaveInput, exerciseIds: string[]): Promise<string[]> {
  if (input.exercises.length === 0) return [];
  const { data, error } = await supabase
    .from("strength_session_exercises")
    .insert(
      input.exercises.map((ex, i) => ({
        session_id: sessionId,
        exercise_id: exerciseIds[i],
        position: i + 1,
        notes: ex.notes,
        superset_group: ex.supersetGroup,
      }))
    )
    .select("id, position");
  if (error) throw new Error(error.message);
  const seRows = (data ?? []) as { id: string; position: number }[];
  const idByPosition = new Map(seRows.map((r) => [r.position, r.id]));
  const newIds = seRows.map((r) => r.id);

  const setRows = input.exercises.flatMap((ex, i) =>
    ex.sets.map((s, j) => ({
      session_exercise_id: idByPosition.get(i + 1)!,
      set_order: j + 1,
      weight_kg: s.weightKg,
      reps: s.reps,
      duration_sec: s.durationSec,
      is_warmup: s.isWarmup,
      assist_kg: s.assistKg,
      is_drop: s.isDrop,
    }))
  );
  if (setRows.length > 0) {
    const { error: setError } = await supabase.from("strength_sets").insert(setRows);
    if (setError) {
      await supabase.from("strength_session_exercises").delete().in("id", newIds);
      throw new Error(setError.message);
    }
  }
  return newIds;
}

function sessionRow(input: StrengthSaveInput) {
  return {
    name: input.name,
    label: input.label,
    date: input.date,
    time: input.time,
    duration_min: input.durationMin,
    notes: input.notes,
  };
}

export async function createStrengthSession(input: StrengthSaveInput): Promise<string> {
  const exerciseIds = await resolveExerciseIds(input);
  const { data, error } = await supabase.from("strength_sessions").insert(sessionRow(input)).select("id").single();
  if (error) throw new Error(error.message);
  const sessionId = (data as { id: string }).id;
  try {
    await insertChildren(sessionId, input, exerciseIds);
  } catch (e) {
    await supabase.from("strength_sessions").delete().eq("id", sessionId);
    throw e;
  }
  return sessionId;
}

/** Edit: new exercises/sets go in first, then the old ones are removed, so a failure never leaves the workout empty. */
export async function updateStrengthSession(id: string, input: StrengthSaveInput): Promise<void> {
  const exerciseIds = await resolveExerciseIds(input);
  const { data: oldRows, error: oldError } = await supabase
    .from("strength_session_exercises")
    .select("id")
    .eq("session_id", id);
  if (oldError) throw new Error(oldError.message);
  const oldIds = ((oldRows ?? []) as { id: string }[]).map((r) => r.id);

  await insertChildren(id, input, exerciseIds);

  if (oldIds.length > 0) {
    const { error: delError } = await supabase.from("strength_session_exercises").delete().in("id", oldIds);
    if (delError) throw new Error(delError.message);
  }
  const { error } = await supabase.from("strength_sessions").update(sessionRow(input)).eq("id", id);
  if (error) throw new Error(error.message);
}

export async function deleteStrengthSession(id: string): Promise<void> {
  const { error } = await supabase.from("strength_sessions").delete().eq("id", id);
  if (error) throw new Error(error.message);
}
