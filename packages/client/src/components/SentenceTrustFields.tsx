import type { SentenceAuthorship, SentenceSortState, TextLevel } from "@sentence-bank/types";

import { useId } from "react";

import {
  SENTENCE_AUTHORSHIP_INFO,
  SENTENCE_AUTHORSHIPS,
  SENTENCE_SORT_STATE_LABELS,
  SENTENCE_SORT_STATES,
  TEXT_LEVEL_LABELS,
  TEXT_LEVELS,
} from "@sentence-bank/types";

import { Label } from "@/components/ui/label";

const selectClass = "w-full rounded-md border bg-background px-2 py-1.5 text-sm";

/** The values the trust pickers edit, as held by the form that renders them. */
export interface SentenceTrustValue {
  authorship: SentenceAuthorship | null;
  textLevel: TextLevel | null;
  sortState: SentenceSortState;
}

/** A graded/native select whose empty option inherits. Shared by the sentence and Origin forms. */
export function TextLevelSelect({
  value,
  onChange,
  inheritLabel,
  id,
}: {
  value: TextLevel | null;
  onChange: (value: TextLevel | null) => void;
  /** What the empty option means here, e.g. "Same as its Origin". */
  inheritLabel: string;
  id?: string;
}) {
  return (
    <select
      id={id}
      className={selectClass}
      value={value ?? ""}
      onChange={e => onChange(e.target.value === "" ? null : (e.target.value as TextLevel))}
    >
      <option value="">{inheritLabel}</option>
      {TEXT_LEVELS.map(level => (
        <option
          key={level}
          value={level}
        >
          {TEXT_LEVEL_LABELS[level]}
        </option>
      ))}
    </select>
  );
}

/**
 * The three trust pickers on a sentence form: who wrote the Japanese, whether it is graded or native
 * (blank inherits the Origin's), and whether it has been sorted.
 */
export function SentenceTrustFields({
  value,
  onChange,
}: {
  value: SentenceTrustValue;
  onChange: (value: SentenceTrustValue) => void;
}) {
  const id = useId();
  return (
    <div className="grid gap-4 sm:col-span-2 sm:grid-cols-3">
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-author`}>Written by</Label>
        <select
          id={`${id}-author`}
          className={selectClass}
          value={value.authorship ?? ""}
          onChange={e =>
            onChange({
              ...value,
              authorship: e.target.value === "" ? null : (e.target.value as SentenceAuthorship),
            })
          }
        >
          <option value="">Not recorded</option>
          {SENTENCE_AUTHORSHIPS.map(a => (
            <option
              key={a}
              value={a}
            >
              {SENTENCE_AUTHORSHIP_INFO[a].label}
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-level`}>Text level</Label>
        <TextLevelSelect
          id={`${id}-level`}
          value={value.textLevel}
          onChange={textLevel =>
            onChange({
              ...value,
              textLevel,
            })
          }
          inheritLabel="Same as its Origin"
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-sorted`}>Sorted</Label>
        <select
          id={`${id}-sorted`}
          className={selectClass}
          value={value.sortState}
          onChange={e =>
            onChange({
              ...value,
              sortState: e.target.value as SentenceSortState,
            })
          }
        >
          {SENTENCE_SORT_STATES.map(s => (
            <option
              key={s}
              value={s}
            >
              {SENTENCE_SORT_STATE_LABELS[s]}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
