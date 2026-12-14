import type {
  GrammarRuleSummary,
  RuleLinkCandidate,
  RuleLinkSuggestion,
} from "@sentence-bank/types";

import { useMemo, useState } from "react";

import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useApplyRuleLinks } from "@/hooks/useGrammarPoints";
import { changesToApply, initialChoice, NO_RULE, rowGroup } from "@/lib/grammar-rule-links";

const GROUP_ORDER = {
  proposed: 0,
  linked: 1,
  none: 2,
} as const;

function CandidateNote({ candidate }: { candidate: RuleLinkCandidate }) {
  return (
    <div className="space-y-0.5 text-sm">
      <p>
        <span className="text-muted-foreground">Why: </span>
        {candidate.reasons.join("; ") || "—"}
      </p>
      {candidate.alsoLinkedTo.length > 0 ? (
        <p className="text-muted-foreground">
          {`Also linked to: ${candidate.alsoLinkedTo.join(", ")}`}
        </p>
      ) : null}
    </div>
  );
}

function RuleLinkRow({
  row,
  rules,
  choice,
  onChoose,
}: {
  row: RuleLinkSuggestion;
  rules: GrammarRuleSummary[];
  choice: string;
  onChoose: (slug: string) => void;
}) {
  const proposed = [row.suggestion, ...row.alternatives].filter(
    (c): c is RuleLinkCandidate => c !== null,
  );
  const proposedSlugs = new Set(proposed.map(c => c.slug));
  const others = rules.filter(r => !proposedSlugs.has(r.slug));
  const chosen = proposed.find(c => c.slug === choice);
  const changed = (choice === NO_RULE ? null : choice) !== row.currentSlug;

  return (
    <Card>
      <CardHeader className="gap-2">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <CardTitle className="text-lg">{row.title}</CardTitle>
            {row.nuance ? <p className="text-sm text-muted-foreground">{row.nuance}</p> : null}
            <div className="flex flex-wrap gap-1">
              {row.currentSlug ? (
                <Badge variant="secondary">{`Linked: ${row.currentSlug}`}</Badge>
              ) : null}
              {changed ? <Badge>Will change</Badge> : null}
            </div>
          </div>
          <Select
            value={choice}
            onValueChange={onChoose}
          >
            <SelectTrigger
              className="w-72"
              aria-label={`Rule for ${row.title}`}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_RULE}>No rule</SelectItem>
              {proposed.length > 0 ? (
                <SelectGroup>
                  <SelectLabel>Proposed</SelectLabel>
                  {proposed.map(c => (
                    <SelectItem
                      key={c.slug}
                      value={c.slug}
                    >
                      {c.title}
                    </SelectItem>
                  ))}
                </SelectGroup>
              ) : null}
              <SelectGroup>
                <SelectLabel>All rules</SelectLabel>
                {others.map(r => (
                  <SelectItem
                    key={r.slug}
                    value={r.slug}
                  >
                    {r.title}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
      </CardHeader>
      <CardContent>
        {chosen ? (
          <CandidateNote candidate={chosen} />
        ) : (
          <p className="text-sm text-muted-foreground">
            {row.suggestion
              ? "You picked something other than the proposal."
              : `No rule matched its title${row.examplesChecked > 0 ? ` or its ${row.examplesChecked} example sentences` : ""}.`}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * Review proposed analyzer rules for settled grammar points. Nothing is written until Apply, and only
 * rows whose choice differs from what is stored are sent.
 */
export function GrammarRuleLinkReview({
  rules,
  suggestions,
}: {
  rules: GrammarRuleSummary[];
  suggestions: RuleLinkSuggestion[];
}) {
  const [choices, setChoices] = useState<Record<string, string>>({});
  const apply = useApplyRuleLinks();

  const rows = useMemo(
    () =>
      [...suggestions].sort(
        (a, b) =>
          GROUP_ORDER[rowGroup(a)] - GROUP_ORDER[rowGroup(b)] || a.title.localeCompare(b.title),
      ),
    [suggestions],
  );
  const changes = changesToApply(suggestions, choices);
  const proposedCount = suggestions.filter(s => rowGroup(s) === "proposed").length;

  async function onApply() {
    try {
      const count = await apply.mutateAsync(changes);
      setChoices({});
      toast.success(`Updated ${count} grammar ${count === 1 ? "point" : "points"}`);
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  if (suggestions.length === 0) {
    return <p className="text-muted-foreground">There are no settled grammar points yet.</p>;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {`${proposedCount} new ${proposedCount === 1 ? "proposal" : "proposals"} · ${suggestions.length} settled points`}
        </p>
        <Button
          onClick={onApply}
          disabled={changes.length === 0 || apply.isPending}
        >
          {apply.isPending
            ? "Applying…"
            : `Apply ${changes.length} ${changes.length === 1 ? "change" : "changes"}`}
        </Button>
      </div>
      {rows.map(row => (
        <RuleLinkRow
          key={row.pointId}
          row={row}
          rules={rules}
          choice={choices[row.pointId] ?? initialChoice(row)}
          onChoose={slug =>
            setChoices(prev => ({
              ...prev,
              [row.pointId]: slug,
            }))
          }
        />
      ))}
    </div>
  );
}
