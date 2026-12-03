import { MultiSelect } from "@/components/ui/multi-select";
import { useCreateTheme, useThemes } from "@/hooks/useThemes";

/**
 * Multi-select over the app's own themes, with inline "Create …" for a theme that doesn't
 * exist yet (the TermPicker pattern). Selected ids that no longer resolve to a theme simply don't
 * render — deleting a theme degrades gracefully.
 */
export function ThemePicker({
  value,
  onChange,
  ariaLabel = "Themes",
}: {
  value: string[];
  onChange: (themeIds: string[]) => void;
  ariaLabel?: string;
}) {
  const {
    data: themes, isLoading,
  } = useThemes();
  const createTheme = useCreateTheme();

  const options = (themes ?? []).map(t => ({
    value: t.id,
    label: t.name,
  }));

  async function handleCreate(name: string) {
    try {
      const created = await createTheme.mutateAsync({
        name,
      });
      onChange([...value, created.id]);
    }
    catch {
      // The hook already toasts; the typed name is preserved for a retry.
    }
  }

  return (
    <MultiSelect
      value={value}
      onChange={onChange}
      options={options}
      ariaLabel={ariaLabel}
      placeholder="Add themes…"
      searchPlaceholder="Search or create a theme…"
      creatable
      onCreate={name => void handleCreate(name)}
      creating={createTheme.isPending}
      emptyText={isLoading ? "Loading themes…" : "No themes yet. Type to create one."}
    />
  );
}
