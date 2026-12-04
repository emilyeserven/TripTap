import type { LearnerGoal, StudyGoal } from "@sentence-bank/types";

import { useState } from "react";

import { GOAL_STREAK_DAYS } from "@sentence-bank/types";
import { Link } from "@tanstack/react-router";
import { CheckIcon, FlameIcon, TargetIcon } from "lucide-react";
import { toast } from "sonner";

import { LearningAreaBadges } from "@/components/LearningAreaBadges";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAdvanceGoal, useStudyDailyOptions } from "@/hooks/useStudy";

/** One goal row: title, role, grammar points, and each resource's section progress. */
function GoalRow({
  goal,
  resolved,
  main,
}: {
  goal: LearnerGoal;
  resolved: StudyGoal | undefined;
  main: boolean;
}) {
  return (
    <div className="space-y-1.5 rounded-md border p-2 text-sm">
      <div className="flex items-center justify-between gap-2">
        <span className="space-y-0.5">
          <span className="block text-xs text-muted-foreground">{main ? "Main goal" : "Sub goal"}</span>
          <span className="block font-medium">{goal.title}</span>
          {goal.notes && <span className="block text-xs text-muted-foreground">{goal.notes}</span>}
        </span>
        {goal.learningAreas.length > 0 && <LearningAreaBadges areas={goal.learningAreas} />}
      </div>
      {resolved && resolved.grammarPoints.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {resolved.grammarPoints.map(point => (
            <Badge
              key={point.id}
              variant="outline"
            >
              {point.title
                ? (
                  <Link
                    to="/grammar-notes/$id"
                    params={{
                      id: point.id,
                    }}
                    className="hover:underline"
                  >
                    {point.title}
                  </Link>
                )
                : "Missing grammar point"}
            </Badge>
          ))}
        </div>
      )}
      {resolved?.resources.map(resource => (
        <p
          key={resource.resourceId}
          className="text-xs text-muted-foreground"
        >
          {resource.title ?? "A resource"}
          {resource.sections.length > 0
            && ` · ${resource.sectionsDone} of ${resource.sections.length} sections done`}
        </p>
      ))}
    </div>
  );
}

/**
 * The Today page's goals: the main goal and its queued sub goals, with grammar points, section
 * progress and the main-goal streak, resolved by the same daily-options endpoint the LLM reads. At
 * {@link GOAL_STREAK_DAYS} days in a row it asks whether the main goal is done, and "Done, next goal"
 * advances (archives it, promotes the first sub goal).
 */
export function TodayGoalsCard({
  goals,
}: {
  goals: LearnerGoal[];
}) {
  const day = useStudyDailyOptions();
  const advance = useAdvanceGoal();
  const resolved = new Map([day.data?.goals.main, ...(day.data?.goals.subs ?? [])]
    .filter((g): g is StudyGoal => Boolean(g))
    .map(g => [g.id, g]));
  const status = day.data?.goalStatus;
  // The quiet "Main goal done" link asks once more, so a stray click doesn't archive the goal.
  const [confirming, setConfirming] = useState(false);

  const finishMain = () => {
    setConfirming(false);
    advance.mutate(undefined, {
      onSuccess: () => toast.success(goals[1] ? `"${goals[1].title}" is now your main goal` : "Goal done"),
      onError: err => toast.error("Couldn't advance the goal", {
        description: err instanceof Error ? err.message : undefined,
      }),
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <TargetIcon className="size-4" />
          Your goals
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {goals.length === 0
          ? (
            <p className="text-sm text-muted-foreground">
              No goals set.
              {" "}
              <Link
                to="/profile"
                className="
                  text-primary
                  hover:underline
                "
              >
                Set a main goal
              </Link>
              {" "}
              to work toward.
            </p>
          )
          : (
            <>
              {status && status.streakDays > 0 && (
                <p className="flex items-center gap-1.5 text-sm">
                  <FlameIcon className="size-4 text-orange-500" />
                  {status.streakDays}
                  {" "}
                  {status.streakDays === 1 ? "day" : "days"}
                  {" "}
                  in a row on your main goal
                  {status.progressToday ? ", including today." : "."}
                </p>
              )}
              {status?.streakReached && (
                <div
                  className="
                    space-y-2 rounded-md border border-dashed p-2 text-sm
                  "
                >
                  <p>
                    That&apos;s {GOAL_STREAK_DAYS}+ days on &ldquo;{goals[0].title}&rdquo;. Is it done?
                    {status.next ? ` "${status.next.title}" would be next.` : ""}
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    onClick={finishMain}
                    disabled={advance.isPending}
                  >
                    <CheckIcon className="size-4" />
                    {status.next ? "Done, next goal" : "Done"}
                  </Button>
                </div>
              )}
              {goals.map((goal, index) => (
                <GoalRow
                  key={goal.id}
                  goal={goal}
                  resolved={resolved.get(goal.id)}
                  main={index === 0}
                />
              ))}
              <div className="flex items-center gap-3">
                <Link
                  to="/profile"
                  className="
                    text-sm text-primary
                    hover:underline
                  "
                >
                  Edit goals
                </Link>
                {!status?.streakReached && (confirming
                  ? (
                    <>
                      <span className="text-sm text-muted-foreground">Archive the main goal?</span>
                      <Button
                        type="button"
                        size="sm"
                        onClick={finishMain}
                        disabled={advance.isPending}
                      >
                        Yes, it&apos;s done
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setConfirming(false)}
                      >
                        Cancel
                      </Button>
                    </>
                  )
                  : (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setConfirming(true)}
                    >
                      Main goal done
                    </Button>
                  ))}
              </div>
            </>
          )}
      </CardContent>
    </Card>
  );
}
