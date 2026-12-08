import type { RenshuuTrackedSchedule } from "@sentence-bank/types";

import { useEffect, useRef, useState } from "react";

import { Check, Loader2, Plus, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useRenshuuSettings, useUpdateRenshuuSettings } from "@/hooks/useSettings";

/**
 * Settings card for what the study API reports from Renshuu: the daily vocab target, the schedules
 * to list (by Renshuu id, with an optional label), and the one schedule watched for the load
 * warning. Read by `GET /api/study/daily-options`; nothing is written to Renshuu.
 */
export function RenshuuStudyCard() {
  const settings = useRenshuuSettings();
  const update = useUpdateRenshuuSettings();
  const [target, setTarget] = useState("100");
  const [schedules, setSchedules] = useState<RenshuuTrackedSchedule[]>([]);
  const [loadScheduleId, setLoadScheduleId] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const hydrated = useRef(false);
  useEffect(() => {
    const study = settings.data?.study;
    if (hydrated.current || !study) return;
    hydrated.current = true;
    setTarget(String(study.dailyVocabTarget));
    setSchedules(study.schedules);
    setLoadScheduleId(study.loadScheduleId);
  }, [settings.data]);

  function updateRow(index: number, patch: Partial<RenshuuTrackedSchedule>) {
    // Keep the load mark on a row whose id is being edited.
    if (patch.id !== undefined && schedules[index]?.id === loadScheduleId)
      setLoadScheduleId(patch.id || null);
    setSchedules(rows =>
      rows.map((row, i) =>
        i === index
          ? {
              ...row,
              ...patch,
            }
          : row,
      ),
    );
  }

  function removeRow(index: number) {
    if (schedules[index]?.id === loadScheduleId) setLoadScheduleId(null);
    setSchedules(rows => rows.filter((_, i) => i !== index));
  }

  const parsedTarget = Number(target);
  const targetValid = target.trim() !== "" && Number.isInteger(parsedTarget) && parsedTarget >= 0;

  async function save() {
    const rows = schedules
      .map(s => ({
        id: s.id.trim(),
        label: s.label.trim(),
      }))
      .filter(s => s.id !== "");
    await update.mutateAsync({
      dailyVocabTarget: parsedTarget,
      schedules: rows,
      loadScheduleId:
        loadScheduleId && rows.some(r => r.id === loadScheduleId) ? loadScheduleId : null,
    });
    setSaved(true);
    globalThis.setTimeout(() => setSaved(false), 1500);
  }

  const busy = update.isPending;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Renshuu in the study API</CardTitle>
        <CardDescription>
          What the daily options report from Renshuu: vocab questions today against a target, and
          the reviews due in the schedules below. The schedule id is the number in{" "}
          <code>renshuu.org/lesson/c/&lt;id&gt;/…</code>. With no schedules listed, every schedule
          that isn&apos;t frozen is reported.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {settings.isLoading ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : (
          <>
            <div className="max-w-48 space-y-2">
              <Label htmlFor="renshuu-daily-target">Daily vocab target</Label>
              <Input
                id="renshuu-daily-target"
                type="number"
                min={0}
                value={target}
                onChange={event => setTarget(event.target.value)}
                disabled={busy}
              />
            </div>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Schedules</legend>
              {schedules.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  None listed: all unfrozen schedules are reported.
                </p>
              ) : null}
              {schedules.map((row, index) => (
                <div
                  // Rows have no stable id until saved; the index is the identity while editing.

                  key={index}
                  className="flex flex-wrap items-center gap-2"
                >
                  <Input
                    aria-label={`Schedule ${index + 1} id`}
                    className="w-32"
                    inputMode="numeric"
                    placeholder="Schedule id"
                    value={row.id}
                    onChange={event =>
                      updateRow(index, {
                        id: event.target.value,
                      })
                    }
                    disabled={busy}
                  />
                  <Input
                    aria-label={`Schedule ${index + 1} label`}
                    className="w-48"
                    placeholder="Label (optional)"
                    value={row.label}
                    onChange={event =>
                      updateRow(index, {
                        label: event.target.value,
                      })
                    }
                    disabled={busy}
                  />
                  <label className="flex items-center gap-1.5 text-sm">
                    <input
                      type="radio"
                      name="renshuu-load-schedule"
                      checked={row.id !== "" && row.id === loadScheduleId}
                      onChange={() => setLoadScheduleId(row.id)}
                      disabled={busy || row.id.trim() === ""}
                    />
                    Watch load
                  </label>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove schedule ${index + 1}`}
                    onClick={() => removeRow(index)}
                    disabled={busy}
                  >
                    <X className="size-4" />
                  </Button>
                </div>
              ))}
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setSchedules(rows => [
                      ...rows,
                      {
                        id: "",
                        label: "",
                      },
                    ])
                  }
                  disabled={busy}
                >
                  <Plus className="size-4" />
                  Add schedule
                </Button>
                {loadScheduleId ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setLoadScheduleId(null)}
                    disabled={busy}
                  >
                    Stop watching load
                  </Button>
                ) : null}
              </div>
              <p className="text-xs text-muted-foreground">
                &quot;Watch load&quot; marks the schedule whose due reviews are tracked day to day:
                if they don&apos;t go down for 3 days in a row, the LLM suggests adding fewer new
                words.
              </p>
            </fieldset>
            <div className="flex items-center gap-3">
              <Button
                type="button"
                onClick={() => void save()}
                disabled={busy || !targetValid}
              >
                {busy ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : saved ? (
                  <Check className="size-4" />
                ) : null}
                {saved ? "Saved" : "Save"}
              </Button>
              {update.isError ? (
                <p className="text-sm text-destructive">{update.error.message}</p>
              ) : null}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
