import type { GrammarPoint } from "@sentence-bank/types";

import { useState } from "react";

import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useUpdateGrammarPoint } from "@/hooks/useGrammarPoints";

/**
 * The fields only the master grammar type carries, editable on any grammar point's page — today
 * just the optional Renshuu grammar id, stored so the matching Renshuu entry never has to be
 * looked up again.
 */
export function GrammarPointPanel({
  point,
}: { point: GrammarPoint }) {
  const [draft, setDraft] = useState(point.renshuuGrammarId ?? "");
  const update = useUpdateGrammarPoint();
  const next = draft.trim() || null;
  const dirty = next !== point.renshuuGrammarId;

  async function save() {
    try {
      await update.mutateAsync({
        id: point.id,
        input: {
          renshuuGrammarId: next,
        },
      });
      toast.success(next ? "Renshuu grammar id saved" : "Renshuu grammar id cleared");
    }
    catch (err) {
      toast.error((err as Error).message);
    }
  }

  return (
    <div className="space-y-1.5">
      <Label htmlFor={`renshuu-grammar-${point.id}`}>Renshuu grammar id (optional)</Label>
      <div className="flex max-w-sm gap-2">
        <Input
          id={`renshuu-grammar-${point.id}`}
          value={draft}
          onChange={e => setDraft(e.target.value)}
          placeholder="e.g. 4821"
          inputMode="numeric"
        />
        <Button
          variant="outline"
          onClick={() => void save()}
          disabled={!dirty || update.isPending}
        >
          Save
        </Button>
      </div>
    </div>
  );
}
