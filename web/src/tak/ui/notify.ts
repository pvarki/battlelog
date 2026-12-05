import { notifications } from "@mantine/notifications";
import type { WriteOutcome } from "../core/writes.ts";

export const notifyFailure = (title: string) => (err: unknown) =>
  notifications.show({
    color: "danger",
    title,
    message: err instanceof Error ? err.message : String(err),
  });

/** Tells the user when a change didn't reach TAK; a confirmed one needs no word. */
export const notifyWrite = (outcome: WriteOutcome) => {
  if (outcome === "not-sent")
    notifications.show({
      color: "danger",
      id: "tak-not-sent",
      title: "Not sent to TAK",
      message: "The connection dropped before it went out. Do it again once TAK is live.",
    });
  else if (outcome !== "confirmed")
    notifications.show({
      color: "warning",
      id: "tak-write-reverted",
      title: "TAK didn't take the change",
      message: "The map shows TAK's copy again. Make the change again if it's still needed.",
    });
};
