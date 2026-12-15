import type { Theme } from "@sentence-bank/types";

import { useState } from "react";

import { Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useCreateTheme, useThemes, useDeleteTheme, useUpdateTheme } from "@/hooks/useThemes";

/** One theme: rename in place or delete. Keyed on `updatedAt` upstream so it remounts after a save. */
function ThemeRow({ theme }: { theme: Theme }) {
  const update = useUpdateTheme();
  const remove = useDeleteTheme();
  const [name, setName] = useState(theme.name);

  const dirty = name.trim().length > 0 && name.trim() !== theme.name;
  const pending = update.isPending || remove.isPending;

  return (
    <div className="flex items-center gap-2">
      <Input
        value={name}
        onChange={e => setName(e.target.value)}
        aria-label={`Rename ${theme.name}`}
      />
      <Button
        variant="outline"
        size="sm"
        disabled={!dirty || pending}
        onClick={() =>
          update.mutate({
            id: theme.id,
            input: {
              name: name.trim(),
            },
          })
        }
      >
        Save
      </Button>
      <Button
        variant="ghost"
        size="sm"
        className="text-destructive"
        disabled={pending}
        onClick={() => {
          if (
            globalThis.confirm(
              `Delete the theme “${theme.name}”? Tagged sentences keep working. They just lose this tag.`,
            )
          ) {
            remove.mutate(theme.id);
          }
        }}
      >
        Delete
      </Button>
    </div>
  );
}

/**
 * The theme manager: add, rename, delete. Themes are TripTap's own tag list (the bookmarks app keeps
 * supplying the channel tags). Deleting never touches the items that reference a theme — their
 * stored ids simply stop resolving.
 */
export function ThemesManager() {
  const { data: themes, isLoading, error } = useThemes();
  const create = useCreateTheme();
  const [newName, setNewName] = useState("");

  const canAdd = newName.trim().length > 0 && !create.isPending;

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">
        Themes say what a sentence is about, such as travel or work. They live in TripTap;
        vocabulary, grammar, general and resource tags still come from the bookmarks app.
      </p>

      <form
        className="flex items-center gap-2"
        onSubmit={e => {
          e.preventDefault();
          if (!canAdd) return;
          create.mutate(
            {
              name: newName.trim(),
            },
            {
              onSuccess: () => setNewName(""),
            },
          );
        }}
      >
        <Input
          value={newName}
          onChange={e => setNewName(e.target.value)}
          placeholder="New theme, e.g. Travel"
          aria-label="New theme name"
        />
        <Button
          type="submit"
          disabled={!canAdd}
        >
          <Plus className="size-4" />
          Add
        </Button>
      </form>

      {isLoading ? <p className="text-muted-foreground">Loading…</p> : null}
      {error ? <p className="text-destructive">{error.message}</p> : null}

      <Card>
        <CardContent className="space-y-2 p-4">
          {(themes ?? []).map(theme => (
            <ThemeRow
              key={`${theme.id}:${theme.updatedAt}`}
              theme={theme}
            />
          ))}
          {!isLoading && (themes ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">No themes yet.</p>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
