import { useCallback, useEffect, useRef, useState } from "react";

/**
 * The `execCommand("copy")` path: select `el` (or a temporary off-screen textarea holding `text`) and
 * copy. Returns false when the browser refuses.
 */
function copyWithExecCommand(
  text: string,
  el?: HTMLTextAreaElement | HTMLInputElement | null,
): boolean {
  const doc = globalThis.document;
  if (typeof doc?.execCommand !== "function") return false;
  const temp = el ? null : doc.createElement("textarea");
  if (temp) {
    temp.value = text;
    temp.setAttribute("readonly", "");
    temp.style.position = "fixed";
    temp.style.top = "0";
    temp.style.left = "-9999px";
    temp.style.opacity = "0";
    doc.body.append(temp);
  }
  const target = el ?? temp;
  if (!target) return false;
  try {
    target.focus();
    target.select();
    return doc.execCommand("copy");
  } catch {
    return false;
  } finally {
    temp?.remove();
  }
}

/**
 * Copy text to the clipboard with a `copied` feedback flag. Falls back to the deprecated
 * `document.execCommand("copy")` (via the passed element) when the async Clipboard API is
 * unavailable — the app is served over plain HTTP on a Tailnet, where `navigator.clipboard`
 * is not exposed. Pass the read-only textarea/input holding the text as `fallbackEl`; without one,
 * a temporary off-screen textarea is used, so a button with no visible text box can still copy.
 *
 * Pass `resetAfterMs` for callers that flash "Copied" briefly; callers that clear the flag on
 * their own events (e.g. the export selection changing) use the returned `reset` instead.
 */
export function useCopyToClipboard({ resetAfterMs }: { resetAfterMs?: number } = {}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof globalThis.setTimeout> | null>(null);

  const clearTimer = useCallback(() => {
    if (timer.current !== null) {
      globalThis.clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  // Don't leave a pending timer to fire a state update after unmount.
  useEffect(() => clearTimer, [clearTimer]);

  const reset = useCallback(() => {
    clearTimer();
    setCopied(false);
  }, [clearTimer]);

  const markCopied = useCallback(
    (value: boolean) => {
      clearTimer();
      setCopied(value);
      if (value && resetAfterMs !== undefined) {
        timer.current = globalThis.setTimeout(() => {
          timer.current = null;
          setCopied(false);
        }, resetAfterMs);
      }
    },
    [clearTimer, resetAfterMs],
  );

  const copy = useCallback(
    async (
      text: string,
      fallbackEl?: HTMLTextAreaElement | HTMLInputElement | null,
    ): Promise<boolean> => {
      try {
        if (globalThis.navigator?.clipboard?.writeText) {
          await globalThis.navigator.clipboard.writeText(text);
          markCopied(true);
          return true;
        }
      } catch {
        // fall through to the execCommand path below (needed on plain HTTP)
      }
      if (copyWithExecCommand(text, fallbackEl)) {
        markCopied(true);
        return true;
      }
      markCopied(false);
      return false;
    },
    [markCopied],
  );

  return {
    copied,
    copy,
    reset,
  };
}
