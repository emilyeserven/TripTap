import { resolveThemes } from "@sentence-bank/types";

import { Badge } from "@/components/ui/badge";
import { useThemes } from "@/hooks/useThemes";

function Resolved({
  ids,
}: { ids: string[] }) {
  const {
    data: themes,
  } = useThemes();
  const shown = resolveThemes(themes ?? [], ids);
  if (shown.length === 0) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <span className="text-xs text-muted-foreground">Themes:</span>
      {shown.map(theme => (
        <Badge
          key={theme.id}
          variant="outline"
        >
          {theme.name}
        </Badge>
      ))}
    </span>
  );
}

/**
 * The theme tags on an item. Renders (and fetches) nothing when the item has none, so an untagged
 * card costs no query; ids whose theme was deleted simply don't show.
 */
export function ThemeBadges({
  ids,
}: { ids: string[] | null | undefined }) {
  return ids?.length ? <Resolved ids={ids} /> : null;
}
