"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { removeStrengthWorkout } from "../../actions";

export default function DeleteWorkoutButton({ id, redirectTo }: { id: string; redirectTo: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="flex flex-col">
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          if (!window.confirm("Delete this workout? This can't be undone.")) return;
          startTransition(async () => {
            const result = await removeStrengthWorkout(id);
            if (result?.error) setError(result.error);
            else router.push(redirectTo);
          });
        }}
        className="rounded-xl py-3 text-center font-semibold border disabled:opacity-50"
        style={{ borderColor: "var(--color-negative)", color: "var(--color-negative)" }}
      >
        {pending ? "Deleting…" : "Delete"}
      </button>
      {error && <p className="text-xs mt-1" style={{ color: "var(--color-negative)" }}>{error}</p>}
    </div>
  );
}
