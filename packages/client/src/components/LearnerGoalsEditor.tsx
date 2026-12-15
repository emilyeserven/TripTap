import type { LearnerGoal } from "@sentence-bank/types";

import { useEffect, useState } from "react";

import { MAX_LEARNER_GOALS } from "@sentence-bank/types";
import { ArrowUp, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { GoalGrammarPointsField, GoalResourcesField } from "@/components/GoalTargetsFields";
import { LearningAreaMultiSelect } from "@/components/LearningAreaMultiSelect";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useLearnerProfile, useUpdateLearnerProfile } from "@/hooks/useSettings";
import { newId } from "@/lib/id";

/** An unsaved blank goal. */
function emptyGoal(): LearnerGoal {
  return {
    id: newId(),
    title: "",
    notes: null,
    learningAreas: [],
    grammarPointIds: [],
    resources: [],
  };
}

/** "Main goal" for the first, "Sub goal N" for the rest. */
function goalLabel(index: number): string {
  return index === 0 ? "Main goal" : `Sub goal ${index}`;
}

/**
 * Edits the goal list in place: a main goal and up to two sub goals queued behind it (order matters;
 * "Make main" moves a sub goal to the front). Each goal covers grammar points and bookmark resources
 * (optionally narrowed to sections) plus learning areas. Saving PATCHes the full list (goals without a
 * title are dropped, resources without a bookmark too), matching the tri-state settings contract.
 */
export function LearnerGoalsEditor() {
  const profile = useLearnerProfile();
  const update = useUpdateLearnerProfile();
  const [goals, setGoals] = useState<LearnerGoal[]>([]);
  const [loadedFor, setLoadedFor] = useState<LearnerGoal[] | null>(null);

  // Seed local state once the profile arrives (and re-seed if a save round-trips new data).
  useEffect(() => {
    if (profile.data && profile.data.goals !== loadedFor) {
      setGoals(profile.data.goals);
      setLoadedFor(profile.data.goals);
    }
  }, [profile.data, loadedFor]);

  const patchGoal = (id: string, patch: Partial<LearnerGoal>) => {
    setGoals(prev =>
      prev.map(goal =>
        goal.id === id
          ? {
              ...goal,
              ...patch,
            }
          : goal,
      ),
    );
  };

  const save = () => {
    const cleaned = goals
      .map(goal => ({
        ...goal,
        title: goal.title.trim(),
        notes: goal.notes?.trim() || null,
        resources: goal.resources.filter(r => r.resourceId),
      }))
      .filter(goal => goal.title.length > 0);
    update.mutate(
      {
        goals: cleaned.length > 0 ? cleaned : null,
      },
      {
        onSuccess: () => toast.success("Goals saved"),
        onError: err =>
          toast.error("Couldn't save the goals", {
            description: err instanceof Error ? err.message : undefined,
          }),
      },
    );
  };

  if (profile.isLoading) {
    return <p className="text-sm text-muted-foreground">Loading profile…</p>;
  }

  return (
    <div className="space-y-4">
      {goals.length === 0 && (
        <p className="text-sm text-muted-foreground">
          No goals yet. Set a main goal and up to {MAX_LEARNER_GOALS - 1} sub goals queued behind
          it. Each can cover grammar points, resources and their sections, and learning areas.
        </p>
      )}

      {goals.map((goal, index) => (
        <Card key={goal.id}>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-base">{goalLabel(index)}</CardTitle>
            <div className="flex items-center gap-1">
              {index > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setGoals(prev => [goal, ...prev.filter(g => g.id !== goal.id)])}
                >
                  <ArrowUp className="size-4" />
                  Make main
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-label={`Remove ${goalLabel(index).toLowerCase()}`}
                onClick={() => setGoals(prev => prev.filter(g => g.id !== goal.id))}
              >
                <Trash2 className="size-4" />
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor={`goal-title-${goal.id}`}>Title</Label>
              <Input
                id={`goal-title-${goal.id}`}
                value={goal.title}
                onChange={e =>
                  patchGoal(goal.id, {
                    title: e.target.value,
                  })
                }
                placeholder="e.g. Finish Genki II chapter 15"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`goal-notes-${goal.id}`}>Notes (optional)</Label>
              <Textarea
                id={`goal-notes-${goal.id}`}
                value={goal.notes ?? ""}
                onChange={e =>
                  patchGoal(goal.id, {
                    notes: e.target.value || null,
                  })
                }
                rows={2}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Learning areas</Label>
              <LearningAreaMultiSelect
                value={goal.learningAreas}
                onChange={learningAreas =>
                  patchGoal(goal.id, {
                    learningAreas,
                  })
                }
              />
            </div>
            <GoalGrammarPointsField
              goalId={goal.id}
              value={goal.grammarPointIds}
              onChange={grammarPointIds =>
                patchGoal(goal.id, {
                  grammarPointIds,
                })
              }
            />
            <GoalResourcesField
              value={goal.resources}
              onChange={resources =>
                patchGoal(goal.id, {
                  resources,
                })
              }
            />
          </CardContent>
        </Card>
      ))}

      <div className="flex items-center gap-2">
        {goals.length < MAX_LEARNER_GOALS && (
          <Button
            type="button"
            variant="outline"
            onClick={() => setGoals(prev => [...prev, emptyGoal()])}
          >
            <Plus className="size-4" />
            {goals.length === 0 ? "Add main goal" : "Add sub goal"}
          </Button>
        )}
        <Button
          type="button"
          onClick={save}
          disabled={update.isPending}
        >
          {update.isPending ? "Saving…" : "Save goals"}
        </Button>
      </div>
    </div>
  );
}
