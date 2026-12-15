import { CheckCircle2Icon } from "lucide-react";

import { LearningAreaBadges } from "@/components/LearningAreaBadges";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useLearnerProfile } from "@/hooks/useSettings";

/** "Dec 9, 2026" for an ISO timestamp, in the learner's locale. */
function formatCompletedAt(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/**
 * The goals archived by "Done, next goal" (`profile.completedGoals`, newest first), so finishing a goal
 * leaves a record instead of making it vanish. Hidden until the first goal is finished.
 */
export function CompletedGoalsCard() {
  const profile = useLearnerProfile();
  const completed = profile.data?.completedGoals ?? [];
  if (completed.length === 0) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <CheckCircle2Icon className="size-4" />
          Finished goals
        </CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="space-y-2">
          {completed.map(goal => (
            <li
              key={`${goal.id}-${goal.completedAt}`}
              className="flex items-center justify-between gap-2 rounded-md border p-2 text-sm"
            >
              <span className="space-y-0.5">
                <span className="block font-medium">{goal.title}</span>
                <span className="block text-xs text-muted-foreground">
                  Finished {formatCompletedAt(goal.completedAt)}
                </span>
              </span>
              {goal.learningAreas.length > 0 && <LearningAreaBadges areas={goal.learningAreas} />}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
