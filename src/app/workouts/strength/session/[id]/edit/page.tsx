import { notFound } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { getAllStrengthData } from "@/lib/strengthDb";
import { StrengthTitle } from "../../../components";
import { buildLastTime, draftFromSession } from "../../../formData";
import WorkoutForm from "../../../WorkoutForm";

export const dynamic = "force-dynamic";

export default async function EditStrengthWorkoutPage(props: PageProps<"/workouts/strength/session/[id]/edit">) {
  const { id } = await props.params;
  const { exercises, sessions } = await getAllStrengthData();
  const session = sessions.find((s) => s.id === id);
  if (!session) notFound();

  return (
    <div className="pb-10">
      <PageHeader
        title={<StrengthTitle>Edit Workout</StrengthTitle>}
        subtitle="Strength Trainer"
      />
      <main className="mx-auto max-w-2xl px-4 sm:px-6">
        <WorkoutForm
          sessionId={id}
          initial={draftFromSession(session)}
          exercises={exercises}
          lastTime={buildLastTime(sessions, session)}
        />
      </main>
    </div>
  );
}
