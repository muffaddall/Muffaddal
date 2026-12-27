// Strength Trainer: shared types and every calculation (totals, estimated
// 1RM, PRs, records). Nothing here is ever stored — it's all derived from the
// saved sets, so a workout inserted straight into Supabase and one entered on
// the site come out identical. No server-only imports, so the add/edit form
// can use the same helpers.

export const STRENGTH_LABELS = [
  "push",
  "pull",
  "legs",
  "upper_body",
  "lower_body",
  "full_body",
  "other",
] as const;
export type StrengthLabel = (typeof STRENGTH_LABELS)[number];

export const STRENGTH_LABEL_NAMES: Record<StrengthLabel, string> = {
  push: "Push",
  pull: "Pull",
  legs: "Legs",
  upper_body: "Upper Body",
  lower_body: "Lower Body",
  full_body: "Full Body",
  other: "Other",
};

export function isStrengthLabel(value: string): value is StrengthLabel {
  return (STRENGTH_LABELS as readonly string[]).includes(value);
}

export type StrengthExercise = { id: string; name: string };

export type StrengthSet = {
  id: string;
  setOrder: number;
  weightKg: number;
  reps: number | null;
  durationSec: number | null;
  isWarmup: boolean;
};

export type StrengthSessionExercise = {
  id: string;
  exerciseId: string;
  exerciseName: string;
  position: number;
  notes: string;
  supersetGroup: number | null;
  sets: StrengthSet[]; // sorted by setOrder
};

export type StrengthSession = {
  id: string;
  name: string;
  label: StrengthLabel;
  date: string; // yyyy-MM-dd
  time: string | null; // HH:mm[:ss]
  durationMin: number | null;
  notes: string;
  createdAt: string;
  exercises: StrengthSessionExercise[]; // sorted by position
};

// ---- Basic maths ----

/** Estimated one-rep max (unrounded). 1 rep = the weight; 2–10 reps = Brzycki; >10 = Epley. */
export function estimate1RM(weightKg: number, reps: number): number {
  if (reps <= 0 || weightKg <= 0) return 0;
  if (reps === 1) return weightKg;
  if (reps <= 10) return (weightKg * 36) / (37 - reps);
  return weightKg * (1 + reps / 30);
}

/** Working (non-warm-up) set with reps and a weight above 0 — the only kind that counts towards 1RM/PRs. */
export function isWeightedRepSet(set: StrengthSet): boolean {
  return !set.isWarmup && set.weightKg > 0 && set.reps !== null && set.reps > 0;
}

/** Estimated 1RM to show beside a set, rounded — warm-ups included (display only; warm-ups never count towards totals or PRs). Null for 0 kg and timed sets. */
export function displayed1RM(set: StrengthSet): number | null {
  if (set.weightKg <= 0 || set.reps === null || set.reps <= 0) return null;
  return Math.round(estimate1RM(set.weightKg, set.reps));
}

export function setVolume(set: StrengthSet): number {
  return set.weightKg * (set.reps ?? 0);
}

/** Total kg = weight × reps over every non-warm-up set. */
export function exerciseTotalKg(ex: StrengthSessionExercise): number {
  return ex.sets.filter((s) => !s.isWarmup).reduce((sum, s) => sum + setVolume(s), 0);
}

export function sessionTotalKg(session: StrengthSession): number {
  return session.exercises.reduce((sum, ex) => sum + exerciseTotalKg(ex), 0);
}

/** Display numbers for sets: warm-ups get "W" and don't use up a number. */
export function setLabels(sets: StrengthSet[]): string[] {
  let n = 0;
  return sets.map((s) => (s.isWarmup ? "W" : String(++n)));
}

// ---- Chronology ----

/** Oldest first: by date, then time (missing time counts as start of day), then when it was entered. */
export function compareSessionsChronologically(a: StrengthSession, b: StrengthSession): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  const ta = a.time ?? "";
  const tb = b.time ?? "";
  if (ta !== tb) return ta < tb ? -1 : 1;
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function newestFirst(sessions: StrengthSession[]): StrengthSession[] {
  return [...sessions].sort((a, b) => compareSessionsChronologically(b, a));
}

// ---- PRs ----

export type PrType = "1rm" | "vol" | "weight";
export const PR_TYPE_LABELS: Record<PrType, string> = { "1rm": "1RM", vol: "VOL.", weight: "WEIGHT" };

export type PrBadge = {
  type: PrType;
  sessionId: string;
  sessionDate: string;
  exerciseId: string;
  exerciseName: string;
  setId: string;
  value: number; // 1RM in kg (unrounded), volume in kg, or weight in kg
  weightKg: number;
  reps: number;
};

const EPS = 1e-9;

/** Best set in one session for a PR type (earliest wins a tie; WEIGHT ties go to most reps first). */
function bestSetFor(type: PrType, sets: StrengthSet[]): { set: StrengthSet; value: number } | null {
  let best: { set: StrengthSet; value: number } | null = null;
  for (const set of sets) {
    const reps = set.reps ?? 0;
    const value =
      type === "1rm" ? estimate1RM(set.weightKg, reps) : type === "vol" ? setVolume(set) : set.weightKg;
    if (!best) {
      best = { set, value };
      continue;
    }
    if (value > best.value + EPS) best = { set, value };
    else if (type === "weight" && Math.abs(value - best.value) <= EPS && reps > (best.set.reps ?? 0)) {
      best = { set, value };
    }
    // Otherwise the earlier set (already in best) stays.
  }
  return best;
}

/**
 * Every PR badge across all sessions. Per exercise, sessions are walked
 * oldest first; in each one only the best set for each type can earn that
 * badge, and only if it beats every earlier session. The first session with
 * a qualifying set earns all three. Warm-ups, 0 kg and timed sets never count.
 * Always run over the full history, so adding/editing/deleting an older
 * workout re-shuffles later badges automatically.
 */
export function computePrBadges(sessions: StrengthSession[]): PrBadge[] {
  const ordered = [...sessions].sort(compareSessionsChronologically);
  const bestSoFar = new Map<string, Record<PrType, number>>();
  const badges: PrBadge[] = [];

  for (const session of ordered) {
    // An exercise could appear twice in one session — pool its sets.
    const setsByExercise = new Map<string, { name: string; sets: StrengthSet[] }>();
    for (const ex of session.exercises) {
      const entry = setsByExercise.get(ex.exerciseId) ?? { name: ex.exerciseName, sets: [] };
      entry.sets.push(...ex.sets.filter(isWeightedRepSet));
      setsByExercise.set(ex.exerciseId, entry);
    }
    for (const [exerciseId, { name, sets }] of setsByExercise) {
      if (sets.length === 0) continue;
      const prev = bestSoFar.get(exerciseId);
      const next: Record<PrType, number> = prev ? { ...prev } : { "1rm": 0, vol: 0, weight: 0 };
      for (const type of ["1rm", "vol", "weight"] as const) {
        const best = bestSetFor(type, sets);
        if (!best) continue;
        if (!prev || best.value > prev[type] + EPS) {
          badges.push({
            type,
            sessionId: session.id,
            sessionDate: session.date,
            exerciseId,
            exerciseName: name,
            setId: best.set.id,
            value: best.value,
            weightKg: best.set.weightKg,
            reps: best.set.reps ?? 0,
          });
        }
        next[type] = Math.max(next[type], best.value);
      }
      bestSoFar.set(exerciseId, next);
    }
  }
  return badges;
}

export function badgesBySet(badges: PrBadge[]): Map<string, PrType[]> {
  const map = new Map<string, PrType[]>();
  for (const b of badges) map.set(b.setId, [...(map.get(b.setId) ?? []), b.type]);
  return map;
}

// ---- Exercise records / history ----

export type ExerciseOccurrence = { session: StrengthSession; sets: StrengthSet[]; notes: string[] };

/** Every session an exercise appears in, newest first, with its sets pooled. */
export function exerciseOccurrences(sessions: StrengthSession[], exerciseId: string): ExerciseOccurrence[] {
  const out: ExerciseOccurrence[] = [];
  for (const session of newestFirst(sessions)) {
    const matches = session.exercises.filter((e) => e.exerciseId === exerciseId);
    if (matches.length === 0) continue;
    out.push({
      session,
      sets: matches.flatMap((m) => m.sets),
      notes: matches.map((m) => m.notes).filter(Boolean),
    });
  }
  return out;
}

export type ExerciseKind = "weighted" | "bodyweight" | "timed";

export function exerciseKind(occurrences: ExerciseOccurrence[]): ExerciseKind {
  const working = occurrences.flatMap((o) => o.sets.filter((s) => !s.isWarmup));
  if (working.some(isWeightedRepSet)) return "weighted";
  if (working.some((s) => s.reps !== null && s.reps > 0)) return "bodyweight";
  return "timed";
}

export type TopSet = { set: StrengthSet; value: number };

/** The session's top set, by the measure that fits the exercise. Heaviest weight (ties → most reps → earliest) for weighted, most reps for bodyweight, longest time for timed. */
export function topSet(sets: StrengthSet[], kind: ExerciseKind): TopSet | null {
  const working = sets.filter((s) => !s.isWarmup);
  let best: TopSet | null = null;
  for (const set of working) {
    let value: number;
    if (kind === "weighted") {
      if (!isWeightedRepSet(set)) continue;
      value = set.weightKg;
    } else if (kind === "bodyweight") {
      if (set.reps === null) continue;
      value = set.reps;
    } else {
      if (set.durationSec === null) continue;
      value = set.durationSec;
    }
    if (
      !best ||
      value > best.value + EPS ||
      (kind === "weighted" && Math.abs(value - best.value) <= EPS && (set.reps ?? 0) > (best.set.reps ?? 0))
    ) {
      best = { set, value };
    }
  }
  return best;
}

export type ExerciseSummary = {
  exercise: StrengthExercise;
  sessionCount: number;
  heaviestKg: number;
  lastDate: string | null;
};

/** Exercise list: most sessions first, then most recent. */
export function summarizeExercises(exercises: StrengthExercise[], sessions: StrengthSession[]): ExerciseSummary[] {
  const stats = new Map<string, { ids: Set<string>; heaviest: number; last: string | null }>();
  for (const session of sessions) {
    for (const ex of session.exercises) {
      const s = stats.get(ex.exerciseId) ?? { ids: new Set<string>(), heaviest: 0, last: null };
      s.ids.add(session.id);
      for (const set of ex.sets) if (!set.isWarmup) s.heaviest = Math.max(s.heaviest, set.weightKg);
      if (!s.last || session.date > s.last) s.last = session.date;
      stats.set(ex.exerciseId, s);
    }
  }
  return exercises
    .map((exercise) => {
      const s = stats.get(exercise.id);
      return {
        exercise,
        sessionCount: s?.ids.size ?? 0,
        heaviestKg: s?.heaviest ?? 0,
        lastDate: s?.last ?? null,
      };
    })
    .sort(
      (a, b) =>
        b.sessionCount - a.sessionCount ||
        (b.lastDate ?? "").localeCompare(a.lastDate ?? "") ||
        a.exercise.name.localeCompare(b.exercise.name)
    );
}

// ---- Formatting ----

export function formatKg(kg: number): string {
  const rounded = Math.round(kg * 100) / 100;
  return `${rounded.toLocaleString("en-US", { maximumFractionDigits: 2 })} kg`;
}

export function formatSeconds(sec: number): string {
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return s ? `${m}m ${s}s` : `${m}m`;
}

export function formatDuration(min: number | null): string | null {
  if (min === null || !(min > 0)) return null;
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  if (h === 0) return `${m}m`;
  return m ? `${h}h ${m}m` : `${h}h`;
}

/** "100 kg × 5", "0 kg × 12", "1m" (timed, no weight), "20 kg × 45s". */
export function formatSet(set: StrengthSet): string {
  const weight = formatKg(set.weightKg);
  if (set.reps !== null) return `${weight} × ${set.reps}`;
  const time = formatSeconds(set.durationSec ?? 0);
  return set.weightKg > 0 ? `${weight} × ${time}` : time;
}

export function formatTime12h(time: string | null): string | null {
  if (!time) return null;
  const [hStr, mStr] = time.split(":");
  const h = Number(hStr);
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${mStr} ${suffix}`;
}

export function formatFullDate(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function formatShortDate(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function sessionTitle(session: { name: string; label: StrengthLabel }): string {
  return session.name.trim() || `${STRENGTH_LABEL_NAMES[session.label]} Workout`;
}

export const SUPERSET_COLORS = ["#f472b6", "#4ad9ff", "#ffc247", "#a78bfa", "#34d399", "#ff6b4a"];
