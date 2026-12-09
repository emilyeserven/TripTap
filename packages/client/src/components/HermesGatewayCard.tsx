import { useEffect, useState } from "react";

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
import { useHermesSettings, useUpdateHermesSettings } from "@/hooks/useSettings";

/**
 * Settings card for the optional Hermes gateway: the learner's own Hermes Agent API server. With a URL
 * and key set, prompts the app builds for copy-paste (the tutor-lesson notes import) get a "Run with
 * Hermes" button. The key is stored server-side and only ever shown masked; a blank key field leaves
 * the stored key unchanged.
 */
export function HermesGatewayCard() {
  const {
    data, isLoading,
  } = useHermesSettings();
  const update = useUpdateHermesSettings();
  const [url, setUrl] = useState("");
  const [model, setModel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setUrl(data?.url ?? "");
    setModel(data?.model ?? "");
  }, [data?.url, data?.model]);

  const busy = update.isPending;
  const keyState = data?.apiKey;
  const status = data?.configured ? "Connected" : "Not set";
  const dirty = url.trim() !== (data?.url ?? "") || model.trim() !== (data?.model ?? "") || apiKey.trim() !== "";

  async function save() {
    await update.mutateAsync({
      url: url.trim(),
      model: model.trim(),
      ...(apiKey.trim()
        ? {
          apiKey: apiKey.trim(),
        }
        : {}),
    });
    setApiKey("");
    setSaved(true);
    globalThis.setTimeout(() => setSaved(false), 1500);
  }

  async function clear() {
    await update.mutateAsync({
      url: "",
      model: "",
      apiKey: "",
    });
    setApiKey("");
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Hermes gateway</CardTitle>
        <CardDescription>
          Optional. Your
          {" "}
          <a
            href="https://hermes-agent.nousresearch.com/docs/user-guide/features/api-server"
            target="_blank"
            rel="noreferrer"
            className="underline underline-offset-2"
          >
            Hermes Agent API server
          </a>
          , so prompts such as &quot;Convert notes to study items&quot; on a tutor lesson can run with one
          click instead of copy and paste. Enable it with
          {" "}
          <code>API_SERVER_ENABLED=true</code>
          {" "}
          and an
          {" "}
          <code>API_SERVER_KEY</code>
          {" "}
          in the profile&apos;s
          {" "}
          <code>.env</code>
          , then run
          {" "}
          <code>hermes gateway</code>
          . TripTap calls it from the server, so it must be reachable from there (e.g. on the same Tailnet).
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {isLoading
          ? <p className="text-sm text-muted-foreground">Loading…</p>
          : (
            <>
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="hermes-url">API server URL</Label>
                  <span className="text-xs text-muted-foreground">{status}</span>
                </div>
                <Input
                  id="hermes-url"
                  type="url"
                  placeholder="http://my-pi:8642"
                  value={url}
                  onChange={event => setUrl(event.target.value)}
                  disabled={busy}
                />
                <p className="text-xs text-muted-foreground">
                  The default port is 8642. For one profile, use its own port, or
                  {" "}
                  <code>/p/&lt;profile&gt;</code>
                  {" "}
                  on a shared listener.
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="hermes-key">API key</Label>
                <Input
                  id="hermes-key"
                  type="password"
                  autoComplete="off"
                  placeholder={keyState?.configured ? `••••${keyState.hint}` : "API_SERVER_KEY"}
                  value={apiKey}
                  onChange={event => setApiKey(event.target.value)}
                  disabled={busy}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="hermes-model">Model name (optional)</Label>
                <Input
                  id="hermes-model"
                  placeholder="hermes-agent"
                  value={model}
                  onChange={event => setModel(event.target.value)}
                  disabled={busy}
                />
                <p className="text-xs text-muted-foreground">
                  Sent as
                  {" "}
                  <code>model</code>
                  . Hermes answers as its configured agent either way; leave blank unless your setup routes by it.
                </p>
              </div>
              <div className="flex items-center gap-3">
                <Button
                  type="button"
                  onClick={() => void save()}
                  disabled={busy || !dirty}
                >
                  {busy
                    ? <Loader2 className="size-4 animate-spin" />
                    : saved
                      ? <Check className="size-4" />
                      : null}
                  {saved ? "Saved" : "Save"}
                </Button>
                {data?.url || keyState?.configured
                  ? (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => void clear()}
                      disabled={busy}
                    >
                      Clear
                    </Button>
                  )
                  : null}
                {update.isError
                  ? <p className="text-sm text-destructive">{update.error.message}</p>
                  : null}
              </div>
            </>
          )}
      </CardContent>
    </Card>
  );
}
