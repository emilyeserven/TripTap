import { useEffect, useRef, useState } from "react";

import { Link } from "@tanstack/react-router";
import { Check, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useStudySettings, useUpdateStudySettings } from "@/hooks/useStudy";

/**
 * Settings card for the LLM-facing study API (`GET /api/study/daily-options`): the public address
 * TripTap is reached at, so the links an LLM shares are absolute and clickable. The server can't
 * reliably learn its own address behind the gateway, so it's entered here.
 */
export function StudyApiCard() {
  const settings = useStudySettings();
  const update = useUpdateStudySettings();
  const [publicBaseUrl, setPublicBaseUrl] = useState("");
  const [saved, setSaved] = useState(false);

  const hydrated = useRef(false);
  useEffect(() => {
    if (hydrated.current || !settings.data) return;
    hydrated.current = true;
    setPublicBaseUrl(settings.data.publicBaseUrl ?? "");
  }, [settings.data]);

  async function save() {
    await update.mutateAsync({
      publicBaseUrl: publicBaseUrl.trim() || null,
    });
    setSaved(true);
    globalThis.setTimeout(() => setSaved(false), 1500);
  }

  const busy = update.isPending;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Study API for an LLM</CardTitle>
        <CardDescription>
          <code>GET /api/study/daily-options</code>
          {" "}
          gives an LLM today&apos;s options with links and ready-made calls. Every call it makes is
          listed in the
          {" "}
          <Link
            to="/study-log"
            className="underline underline-offset-2"
          >
            LLM log
          </Link>
          .
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {settings.isLoading
          ? <p className="text-sm text-muted-foreground">Loading…</p>
          : (
            <>
              <div className="space-y-2">
                <Label htmlFor="study-public-base-url">Public base URL</Label>
                <Input
                  id="study-public-base-url"
                  type="url"
                  placeholder="https://triptap.your-tailnet.ts.net"
                  value={publicBaseUrl}
                  onChange={event => setPublicBaseUrl(event.target.value)}
                  disabled={busy}
                />
                <p className="text-xs text-muted-foreground">
                  The address you open TripTap at. Links in the LLM&apos;s options start with it. Left
                  blank, links use the address a reverse proxy reports, or stay relative.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => void save()}
                  disabled={busy}
                >
                  {busy && <Loader2 className="size-4 animate-spin" />}
                  Save
                </Button>
                {saved && (
                  <Check
                    className="size-4 text-green-600"
                    aria-label="Saved"
                  />
                )}
                {update.error && <p className="text-sm text-destructive">{update.error.message}</p>}
              </div>
            </>
          )}
      </CardContent>
    </Card>
  );
}
