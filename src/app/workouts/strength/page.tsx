import Link from "next/link";
import { PageHeader } from "@/components/PageHeader";
import { FitnessSectionTabs } from "@/components/FitnessSectionTabs";
import { formatMonth } from "@/lib/format";
import { getAllStrengthData } from "@/lib/strengthDb";
import { formatKg, sessionTotalKg } from "@/lib/strength";
import { StrengthTitle } from "./components";

export const dynamic = "force-dynamic";

export default async function StrengthTrainerPage() {
  const { sessions } = await getAllStrengthData();

  const byMonth = new Map<string, { days: Set<string>; totalKg: number; count: number }>();
  for (const s of sessions) {
    const key = s.date.slice(0, 7);
    const m = byMonth.get(key) ?? { days: new Set<string>(), totalKg: 0, count: 0 };
    m.days.add(s.date);
    m.totalKg += sessionTotalKg(s);
    m.count += 1;
    byMonth.set(key, m);
  }
  const months = [...byMonth.entries()].sort((a, b) => b[0].localeCompare(a[0]));

  return (
    <div className="pb-10">
      <PageHeader
        title={<StrengthTitle>Strength Trainer</StrengthTitle>}
      />
      <div className="flex justify-center mb-4">
        <FitnessSectionTabs active="workouts" />
      </div>

      <main className="mx-auto max-w-2xl px-4 sm:px-6 flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3">
          <Link
            href="/workouts/strength/new"
            className="rounded-xl py-3 text-center font-semibold text-black active:scale-[0.99] transition-transform"
            style={{ background: "var(--color-fitness)" }}
          >
            + Add workout
          </Link>
          <Link
            href="/workouts/strength/exercises"
            className="rounded-xl py-3 text-center font-semibold border border-[var(--color-border)] bg-[var(--color-surface)] active:scale-[0.99] transition-transform"
          >
            Exercises
          </Link>
        </div>

        {months.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--color-border)] p-6 text-center">
            <p className="font-semibold mb-1">No workouts yet</p>
            <p className="text-sm text-[var(--color-fg-dim)]">
              Tap &ldquo;Add workout&rdquo; to log your first session. Months will show up here.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {months.map(([key, m]) => (
              <Link
                key={key}
                href={`/workouts/strength/month/${key}`}
                className="rounded-2xl bg-[var(--color-surface)] border border-white/8 p-4 flex items-center justify-between active:scale-[0.99] transition-transform"
              >
                <div>
                  <p className="font-bold text-lg" style={{ color: "var(--color-fitness)" }}>
                    {formatMonth(`${key}-01`)}
                  </p>
                  <p className="text-sm text-white/55">
                    {m.days.size} day{m.days.size === 1 ? "" : "s"} trained · {m.count} workout
                    {m.count === 1 ? "" : "s"}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-display text-2xl leading-none">{formatKg(m.totalKg)}</p>
                  <p className="text-xs text-white/50 mt-1">lifted</p>
                </div>
              </Link>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
