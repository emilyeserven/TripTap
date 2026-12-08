import type { GrammarItem } from "@sentence-bank/types";

import { Accordion } from "@/components/ui/accordion";

import { GrammarItemRow } from "./GrammarItemRow";

export function GrammarPane({ grammar }: { grammar: GrammarItem[] }) {
  return (
    <Accordion
      type="single"
      collapsible
      defaultValue={grammar[0]?.id}
      className="w-full"
    >
      {grammar.map(g => (
        <GrammarItemRow
          key={g.id}
          grammar={g}
        />
      ))}
    </Accordion>
  );
}
