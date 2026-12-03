import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";

import { GrammarRuleLinkReview } from "@/components/GrammarRuleLinkReview";
import { Button } from "@/components/ui/button";
import { useRuleLinkSuggestions } from "@/hooks/useGrammarPoints";
import { usePageTitle } from "@/hooks/usePageTitle";

export const Route = createFileRoute("/grammar-notes/rules")({
  component: GrammarRuleLinksPage,
});

/** Link settled grammar points to the sentence analyzer's rules, so analysis can report them. */
function GrammarRuleLinksPage() {
  usePageTitle("Link grammar to rules");
  const {
    rules, suggestions, isLoading, error,
  } = useRuleLinkSuggestions();

  return (
    <section className="space-y-6">
      <div className="space-y-2">
        <Button
          asChild
          variant="ghost"
          size="sm"
        >
          <Link to="/grammar-notes">
            <ArrowLeft className="size-4" />
            Grammar
          </Link>
        </Button>
        <p className="text-sm text-muted-foreground">
          The sentence analyzer only reports a grammar point once it is linked to the rule that finds
          it. Each settled point gets a proposed rule from its title and example sentences; accept,
          change or clear it, then apply.
        </p>
      </div>
      {error ? <p className="text-destructive">{error.message}</p> : null}
      {isLoading ? <p className="text-muted-foreground">Checking your grammar points against the rules…</p> : null}
      {rules && suggestions
        ? (
          <GrammarRuleLinkReview
            rules={rules}
            suggestions={suggestions}
          />
        )
        : null}
    </section>
  );
}
