import { PageHeader } from "@/components/PageHeader";
import { getAllStrengthData } from "@/lib/strengthDb";
import { StrengthTitle } from "../components";
import { buildLastTime, emptyDraft } from "../formData";
import WorkoutForm from "../WorkoutForm";

export const dynamic = "force-dynamic";

function dubaiToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dubai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export default async function NewStrengthWorkoutPage() {
  const { exercises, sessions } = await getAllStrengthData();
  return (
    <div className="pb-10">
      <PageHeader title={<StrengthTitle>Add Workout</StrengthTitle>} subtitle="Strength Trainer" />
      <main className="mx-auto max-w-2xl px-4 sm:px-6">
        <WorkoutForm
          sessionId={null}
          initial={emptyDraft(dubaiToday())}
          exercises={exercises}
          lastTime={buildLastTime(sessions, null)}
        />
      </main>
    </div>
  );
}
