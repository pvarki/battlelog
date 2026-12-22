import { useState } from "react";
import type { EventResponse } from "../../api.ts";
import { useCallsign } from "../../tak/identity.ts";
import { applyResourceChanges, runAction } from "./run.ts";
import type { Action, ResourceChange } from "./workflow.ts";

/**
 * Runs task buttons and keeps what the widget shows about them: busy, refusal,
 * failed resources. Buttons wait for `ready`: each step records who pressed it.
 */
export const useTaskAction = () => {
  const callsign = useCallsign();
  const ready = !!callsign;
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState<ResourceChange[]>([]);
  const [retrying, setRetrying] = useState(false);

  /** Resolves true when the task was saved (even if a resource then failed). */
  const run = async (task: EventResponse, action: Action): Promise<boolean> => {
    if (!callsign) return false;
    setBusy(true);
    setMessage("");
    try {
      const result = await runAction(task, action, { by: callsign, now: new Date() });
      if (result.kind !== "done") setFailed((prev) => [...prev, ...result.failed]);
      if (result.kind === "refused") {
        setMessage(result.message);
        return false;
      }
      return true;
    } finally {
      setBusy(false);
    }
  };

  const retry = async () => {
    setRetrying(true);
    try {
      setFailed(await applyResourceChanges(failed));
    } finally {
      setRetrying(false);
    }
  };

  return { run, ready, busy, message, failed, retry, retrying };
};
