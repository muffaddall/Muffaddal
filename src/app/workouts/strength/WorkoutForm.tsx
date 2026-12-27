"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { DROP_COLOR, STRENGTH_LABELS, STRENGTH_LABEL_NAMES, WARMUP_COLOR, type StrengthExercise } from "@/lib/strength";
import { saveStrengthWorkout, type StrengthDraftPayload } from "./actions";

type DraftSet = StrengthDraftPayload["exercises"][number]["sets"][number] & { key: string };
type DraftExercise = Omit<StrengthDraftPayload["exercises"][number], "sets"> & { key: string; sets: DraftSet[] };
export type WorkoutDraft = Omit<StrengthDraftPayload, "exercises"> & { exercises: DraftExercise[] };

export type LastTime = Record<
  string,
  {
    date: string;
    sets: { weight: string; reps: string; seconds: string; isWarmup: boolean; assist: string; isDrop: boolean; text: string }[];
  }
>;

const INPUT =
  "rounded-lg bg-white/5 border border-[var(--color-border)] px-2.5 py-2 text-sm outline-none focus:border-[var(--color-accent)] min-w-0";

let keyCounter = 0;
function newKey(): string {
  keyCounter += 1;
  return `k${Date.now().toString(36)}${keyCounter}`;
}

function emptySet(): DraftSet {
  return { key: newKey(), weight: "", reps: "", seconds: "", isWarmup: false, assist: "", isDrop: false };
}

function readDraft(storageKey: string): WorkoutDraft | null {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as WorkoutDraft;
    return parsed && Array.isArray(parsed.exercises) ? parsed : null;
  } catch {
    return null;
  }
}

export default function WorkoutForm({
  sessionId,
  initial,
  exercises,
  lastTime,
}: {
  sessionId: string | null;
  initial: WorkoutDraft;
  exercises: StrengthExercise[];
  lastTime: LastTime;
}) {
  const router = useRouter();
  const storageKey = `strength-draft:${sessionId ?? "new"}`;
  const [draft, setDraft] = useState<WorkoutDraft>(initial);
  const [restored, setRestored] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const loaded = useRef(false);

  // Bring back a half-entered workout after a reload.
  useEffect(() => {
    const saved = readDraft(storageKey);
    loaded.current = true;
    if (saved) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- restoring from browser storage after mount
      setDraft(saved);
      setRestored(true);
    }
  }, [storageKey]);

  useEffect(() => {
    if (!loaded.current) return;
    try {
      // Only keep a draft once something has actually been changed.
      if (JSON.stringify(draft) !== JSON.stringify(initial)) {
        window.localStorage.setItem(storageKey, JSON.stringify(draft));
      } else {
        window.localStorage.removeItem(storageKey);
      }
    } catch {
      // Storage full or blocked — the form still works, it just won't survive a reload.
    }
  }, [draft, initial, storageKey]);

  function update(patch: Partial<WorkoutDraft>) {
    setDraft((d) => ({ ...d, ...patch }));
  }
  function updateExercise(key: string, patch: Partial<DraftExercise>) {
    setDraft((d) => ({ ...d, exercises: d.exercises.map((e) => (e.key === key ? { ...e, ...patch } : e)) }));
  }
  function updateSet(exKey: string, setKey: string, patch: Partial<DraftSet>) {
    setDraft((d) => ({
      ...d,
      exercises: d.exercises.map((e) =>
        e.key === exKey ? { ...e, sets: e.sets.map((s) => (s.key === setKey ? { ...s, ...patch } : s)) } : e
      ),
    }));
  }
  function addSet(exKey: string) {
    setDraft((d) => ({
      ...d,
      exercises: d.exercises.map((e) => {
        if (e.key !== exKey) return e;
        const prev = e.sets[e.sets.length - 1];
        // A new set copies the previous one (as a working set; a drop set stays a drop set).
        const next: DraftSet = prev ? { ...prev, key: newKey(), isWarmup: false } : emptySet();
        return { ...e, sets: [...e.sets, next] };
      }),
    }));
  }
  function removeSet(exKey: string, setKey: string) {
    setDraft((d) => ({
      ...d,
      exercises: d.exercises.map((e) => (e.key === exKey ? { ...e, sets: e.sets.filter((s) => s.key !== setKey) } : e)),
    }));
  }
  function moveExercise(index: number, delta: number) {
    setDraft((d) => {
      const list = [...d.exercises];
      const target = index + delta;
      if (target < 0 || target >= list.length) return d;
      [list[index], list[target]] = [list[target], list[index]];
      if (list[0]) list[0] = { ...list[0], linkedToPrev: false };
      return { ...d, exercises: list };
    });
  }
  function removeExercise(key: string) {
    setDraft((d) => {
      const list = d.exercises.filter((e) => e.key !== key);
      if (list[0]) list[0] = { ...list[0], linkedToPrev: false };
      return { ...d, exercises: list };
    });
  }
  function addExercise(exerciseId: string | null, name: string) {
    setDraft((d) => ({
      ...d,
      exercises: [
        ...d.exercises,
        { key: newKey(), exerciseId, name, notes: "", linkedToPrev: false, timed: false, assisted: false, sets: [emptySet()] },
      ],
    }));
  }
  function copyLastTime(exKey: string, exerciseId: string) {
    const last = lastTime[exerciseId];
    if (!last) return;
    const timed = last.sets.some((s) => s.seconds !== "" && s.reps === "");
    const assisted = last.sets.some((s) => s.assist !== "");
    updateExercise(exKey, {
      assisted,
      timed,
      sets: last.sets.map((s) => ({
        key: newKey(),
        weight: s.weight,
        reps: s.reps,
        seconds: s.seconds,
        isWarmup: s.isWarmup,
        assist: s.assist,
        isDrop: s.isDrop,
      })),
    });
  }

  function discardDraft() {
    try {
      window.localStorage.removeItem(storageKey);
    } catch {}
    setDraft(initial);
    setRestored(false);
  }

  function save() {
    setError(null);
    startTransition(async () => {
      const result = await saveStrengthWorkout(sessionId, draft);
      if ("error" in result) {
        setError(result.error);
        return;
      }
      try {
        window.localStorage.removeItem(storageKey);
      } catch {}
      router.push(`/workouts/strength/session/${result.id}`);
    });
  }

  return (
    <div className="flex flex-col gap-4">
      {restored && (
        <div className="rounded-xl border border-[var(--color-border)] bg-white/5 px-3 py-2 text-sm flex items-center justify-between gap-2">
          <span>Restored your unsaved changes.</span>
          <button type="button" onClick={discardDraft} className="text-white/60 underline shrink-0">
            Discard
          </button>
        </div>
      )}

      <section className="rounded-2xl bg-[var(--color-surface)] border border-white/8 p-4 flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-xs text-white/55">
          Name
          <input
            className={INPUT}
            value={draft.name}
            placeholder="e.g. Evening Workout"
            onChange={(e) => update({ name: e.target.value })}
          />
        </label>
        <div className="flex flex-col gap-1 text-xs text-white/55">
          Label
          <div className="flex flex-wrap gap-1.5">
            {STRENGTH_LABELS.map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => update({ label: l })}
                className="rounded-full px-3 py-1.5 text-sm border transition-colors"
                style={
                  draft.label === l
                    ? { background: "var(--color-fitness)", borderColor: "var(--color-fitness)", color: "#000" }
                    : { borderColor: "var(--color-border)", color: "rgba(255,255,255,0.75)" }
                }
              >
                {STRENGTH_LABEL_NAMES[l]}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <label className="flex flex-col gap-1 text-xs text-white/55">
            Date
            <input type="date" className={INPUT} value={draft.date} onChange={(e) => update({ date: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1 text-xs text-white/55">
            Time
            <input type="time" className={INPUT} value={draft.time} onChange={(e) => update({ time: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1 text-xs text-white/55">
            Minutes
            <input
              type="number"
              inputMode="decimal"
              min="0"
              className={INPUT}
              value={draft.durationMin}
              placeholder="—"
              onChange={(e) => update({ durationMin: e.target.value })}
            />
          </label>
        </div>
        <label className="flex flex-col gap-1 text-xs text-white/55">
          Notes
          <textarea
            className={`${INPUT} min-h-[3rem]`}
            value={draft.notes}
            placeholder="Optional"
            onChange={(e) => update({ notes: e.target.value })}
          />
        </label>
      </section>

      {draft.exercises.length === 0 && (
        <p className="text-sm text-center text-white/55">No exercises yet — add one below.</p>
      )}

      {draft.exercises.map((ex, i) => {
        const last = ex.exerciseId ? lastTime[ex.exerciseId] : undefined;
        let n = 0;
        return (
          <section
            key={ex.key}
            className="rounded-2xl bg-[var(--color-surface)] border border-white/8 p-4 flex flex-col gap-2"
            style={ex.linkedToPrev ? { borderLeft: "4px solid #f472b6" } : undefined}
          >
            <div className="flex items-start justify-between gap-2">
              <p className="font-bold break-words min-w-0">{ex.name}</p>
              <div className="flex items-center gap-1 shrink-0">
                <IconButton label="Move up" disabled={i === 0} onClick={() => moveExercise(i, -1)}>
                  ↑
                </IconButton>
                <IconButton label="Move down" disabled={i === draft.exercises.length - 1} onClick={() => moveExercise(i, 1)}>
                  ↓
                </IconButton>
                <IconButton label="Remove exercise" onClick={() => removeExercise(ex.key)}>
                  ✕
                </IconButton>
              </div>
            </div>
            <input
              className={INPUT}
              value={ex.notes}
              placeholder="Note (e.g. machine, grip)"
              onChange={(e) => updateExercise(ex.key, { notes: e.target.value })}
            />
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-white/70">
              {i > 0 && (
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={ex.linkedToPrev}
                    onChange={(e) => updateExercise(ex.key, { linkedToPrev: e.target.checked })}
                  />
                  Superset with the one above
                </label>
              )}
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={ex.timed} onChange={(e) => updateExercise(ex.key, { timed: e.target.checked })} />
                Timed (seconds)
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={!!ex.assisted}
                  onChange={(e) => updateExercise(ex.key, { assisted: e.target.checked })}
                />
                Assisted (kg of help)
              </label>
            </div>

            {last ? (
              <div className="rounded-lg bg-white/5 px-3 py-2 text-xs text-white/60">
                <div className="flex items-center justify-between gap-2">
                  <span>Last time · {last.date}</span>
                  <button type="button" className="underline" onClick={() => copyLastTime(ex.key, ex.exerciseId!)}>
                    Copy sets
                  </button>
                </div>
                <p className="mt-1">{last.sets.map((s) => s.text).join(", ")}</p>
              </div>
            ) : (
              <p className="text-xs text-white/40">First time logging this exercise.</p>
            )}

            <div className="flex flex-col gap-1.5">
              {ex.sets.map((set) => {
                const label = set.isWarmup ? "W" : set.isDrop ? "D" : String(++n);
                return (
                  <div key={set.key} className="flex items-center gap-2">
                    <button
                      type="button"
                      title="Tap to switch: warm-up (W) → drop set (D) → normal"
                      onClick={() =>
                        updateSet(
                          ex.key,
                          set.key,
                          set.isWarmup
                            ? { isWarmup: false, isDrop: true }
                            : set.isDrop
                              ? { isWarmup: false, isDrop: false }
                              : { isWarmup: true, isDrop: false }
                        )
                      }
                      className="w-9 h-9 rounded-lg border border-[var(--color-border)] font-semibold shrink-0"
                      style={{ color: set.isWarmup ? WARMUP_COLOR : set.isDrop ? DROP_COLOR : "rgba(255,255,255,0.75)" }}
                    >
                      {label}
                    </button>
                    {ex.assisted ? (
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="any"
                        className={`${INPUT} w-full`}
                        value={set.assist ?? ""}
                        placeholder="−kg help"
                        aria-label="Assistance in kg"
                        onChange={(e) => updateSet(ex.key, set.key, { assist: e.target.value })}
                      />
                    ) : (
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="any"
                        className={`${INPUT} w-full`}
                        value={set.weight}
                        placeholder="kg"
                        aria-label="Weight in kg"
                        onChange={(e) => updateSet(ex.key, set.key, { weight: e.target.value })}
                      />
                    )}
                    <span className="text-white/40 text-sm">×</span>
                    {ex.timed ? (
                      <input
                        type="number"
                        inputMode="numeric"
                        min="1"
                        className={`${INPUT} w-full`}
                        value={set.seconds}
                        placeholder="sec"
                        aria-label="Seconds"
                        onChange={(e) => updateSet(ex.key, set.key, { seconds: e.target.value })}
                      />
                    ) : (
                      <input
                        type="number"
                        inputMode="numeric"
                        min="1"
                        className={`${INPUT} w-full`}
                        value={set.reps}
                        placeholder="reps"
                        aria-label="Reps"
                        onChange={(e) => updateSet(ex.key, set.key, { reps: e.target.value })}
                      />
                    )}
                    <IconButton label="Remove set" onClick={() => removeSet(ex.key, set.key)}>
                      ✕
                    </IconButton>
                  </div>
                );
              })}
            </div>
            <p className="text-[11px] text-white/40">Tap a set number to switch it: warm-up (W) → drop set (D) → normal. Leave kg empty for bodyweight.</p>
            <button
              type="button"
              onClick={() => addSet(ex.key)}
              className="rounded-lg border border-dashed border-[var(--color-border)] py-2 text-sm text-white/75"
            >
              + Add set
            </button>
          </section>
        );
      })}

      <ExercisePicker exercises={exercises} onPick={addExercise} />

      {error && (
        <p className="text-sm text-center" style={{ color: "var(--color-negative)" }}>
          {error}
        </p>
      )}

      <div className="grid grid-cols-2 gap-3">
        <Link
          href={sessionId ? `/workouts/strength/session/${sessionId}` : "/workouts/strength"}
          className="rounded-xl py-3 text-center font-semibold border border-[var(--color-border)] bg-[var(--color-surface)]"
        >
          Cancel
        </Link>
        <button
          type="button"
          disabled={pending}
          onClick={save}
          className="rounded-xl py-3 text-center font-semibold text-black disabled:opacity-50"
          style={{ background: "var(--color-fitness)" }}
        >
          {pending ? "Saving…" : "Save workout"}
        </button>
      </div>
    </div>
  );
}

function IconButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="w-8 h-8 rounded-lg border border-[var(--color-border)] text-sm text-white/70 disabled:opacity-30 shrink-0"
    >
      {children}
    </button>
  );
}

function ExercisePicker({
  exercises,
  onPick,
}: {
  exercises: StrengthExercise[];
  onPick: (exerciseId: string | null, name: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const trimmed = query.trim();
  const matches = useMemo(() => {
    const q = trimmed.toLowerCase();
    return (q ? exercises.filter((e) => e.name.toLowerCase().includes(q)) : exercises).slice(0, 30);
  }, [exercises, trimmed]);
  const exact = exercises.some((e) => e.name.toLowerCase() === trimmed.toLowerCase());

  function pick(id: string | null, name: string) {
    onPick(id, name);
    setQuery("");
    setOpen(false);
  }

  return (
    <section className="rounded-2xl border border-dashed border-[var(--color-border)] p-3 flex flex-col gap-2">
      <input
        className={INPUT}
        value={query}
        placeholder="+ Add exercise — search or type a new name"
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
      />
      {open && (
        <div className="flex flex-col max-h-64 overflow-y-auto rounded-lg border border-[var(--color-border)] divide-y divide-white/8">
          {trimmed && !exact && (
            <button type="button" className="text-left px-3 py-2 text-sm" style={{ color: "var(--color-accent)" }} onClick={() => pick(null, trimmed)}>
              + Create &ldquo;{trimmed}&rdquo;
            </button>
          )}
          {matches.map((e) => (
            <button key={e.id} type="button" className="text-left px-3 py-2 text-sm hover:bg-white/5" onClick={() => pick(e.id, e.name)}>
              {e.name}
            </button>
          ))}
          {matches.length === 0 && !trimmed && (
            <p className="px-3 py-2 text-sm text-white/50">No exercises yet — type a name to create one.</p>
          )}
          <button type="button" className="text-left px-3 py-2 text-xs text-white/50" onClick={() => setOpen(false)}>
            Close
          </button>
        </div>
      )}
    </section>
  );
}
