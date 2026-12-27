import { PageHeader } from "@/components/PageHeader";
import { getAllStrengthData } from "@/lib/strengthDb";
import { formatKg, formatShortDate, summarizeExercises } from "@/lib/strength";
import { EmptyState, StrengthTitle } from "../components";
import ExerciseSearchList from "./ExerciseSearchList";

export const dynamic = "force-dynamic";

export default async function StrengthExercisesPage() {
  const { exercises, sessions } = await getAllStrengthData();
  // "Every exercise I've logged" — ones created but never saved in a workout stay out of the list.
  const rows = summarizeExercises(exercises, sessions)
    .filter((r) => r.sessionCount > 0)
    .map((r) => ({
      id: r.exercise.id,
      name: r.exercise.name,
      sessions: r.sessionCount,
      heaviest: r.heaviestKg > 0 ? formatKg(r.heaviestKg) : "Bodyweight",
      last: r.lastDate ? formatShortDate(r.lastDate) : "—",
    }));

  return (
    <div className="pb-10">
      <PageHeader title={<StrengthTitle>Exercises</StrengthTitle>} subtitle="Strength Trainer" />
      <main className="mx-auto max-w-2xl px-4 sm:px-6">
        {rows.length === 0 ? (
          <EmptyState title="No exercises yet">Exercises appear here once you log them in a workout.</EmptyState>
        ) : (
          <ExerciseSearchList rows={rows} />
        )}
      </main>
    </div>
  );
}
