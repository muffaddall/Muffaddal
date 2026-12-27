"use client";

import Link from "next/link";
import { useState } from "react";

export type ExerciseRow = { id: string; name: string; sessions: number; heaviest: string; last: string };

export default function ExerciseSearchList({ rows }: { rows: ExerciseRow[] }) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const filtered = q ? rows.filter((r) => r.name.toLowerCase().includes(q)) : rows;

  return (
    <div className="flex flex-col gap-3">
      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search exercises"
        className="rounded-xl bg-white/5 border border-[var(--color-border)] px-3 py-2.5 text-sm outline-none focus:border-[var(--color-accent)]"
      />
      {filtered.length === 0 ? (
        <p className="text-sm text-center text-white/55 py-4">No exercises match &ldquo;{query.trim()}&rdquo;.</p>
      ) : (
        <div className="rounded-2xl bg-[var(--color-surface)] border border-white/8 divide-y divide-white/8">
          {filtered.map((r) => (
            <Link key={r.id} href={`/workouts/strength/exercises/${r.id}`} className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="font-semibold truncate">{r.name}</p>
                <p className="text-xs text-white/50">
                  {r.sessions} session{r.sessions === 1 ? "" : "s"} · last {r.last}
                </p>
              </div>
              <span className="text-sm tabular-nums text-white/75 shrink-0">{r.heaviest}</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
