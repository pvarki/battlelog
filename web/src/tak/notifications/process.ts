import type { FeedOption } from "../contacts/send-targets.ts";
import type { TakItem } from "../cot.ts";
import type { Notice } from "./notices.ts";

/**
 * The command post's documented step for an observation: verify it (affiliation
 * and symbol), conclude it under the observer's text, mark the name as
 * processed and forward it, RECON first.
 */

export const CONCLUSION_PREFIX = "HQ CONCLUSION: ";

/** A leading underscore marks a name as processed by HQ. */
export const processedName = (name: string) => (name.startsWith("_") ? name : `_${name}`);

/** The observer's text stays on top; a conclusion left at the bare prefix adds nothing. */
export const concludedRemarks = (remarks: string | undefined, conclusion: string) => {
  const added = conclusion.trim();
  if (!added || added === CONCLUSION_PREFIX.trim()) return remarks ?? "";
  return remarks?.trim() ? `${remarks.trimEnd()}\n\n${added}` : added;
};

/** What the observer wrote, without the links of the photos shown beside it. */
export const observerText = (remarks: string | undefined) =>
  (remarks ?? "")
    .replace(/\S*\/Marti\/sync\/content\?hash=[0-9a-f]{64}\S*/gi, "")
    .replace(/[ \t]+$/gm, "")
    .trim();

/** A map item someone else marked: a TAK user's own position or a crossing has nothing to verify. */
export const isProcessable = (notice: Notice, item: TakItem | undefined): item is TakItem =>
  (notice.source === "received" || notice.source === "feed") && !!item && !item.team;

/** The first processable notice after `current` in `queue`, wrapping round; never `current` itself. */
export const nextToProcess = (
  queue: Notice[],
  current: string | undefined,
  processable: (n: Notice) => boolean,
): Notice | undefined => {
  const at = queue.findIndex((n) => n.id === current);
  const rotated = at < 0 ? queue : [...queue.slice(at + 1), ...queue.slice(0, at)];
  return rotated.find(processable);
};

/** The writable feeds named like RECON: the default destination of a processed observation. */
export const reconPreset = (feeds: FeedOption[]): string[] =>
  feeds.filter((f) => f.state === "writable" && /recon/i.test(f.name)).map((f) => f.name);

/** The main button: what saving does, then whether the next one opens. */
export const primaryLabel = (targets: string[], hasNext: boolean) => {
  const [only] = targets;
  const what =
    targets.length === 0
      ? "Save"
      : targets.length === 1 && only
        ? only.startsWith("feed:")
          ? `Add to ${only.slice(5)}`
          : `Send to ${only.replace(/^(role|team):/, "")}`
        : `Forward to ${targets.length}`;
  return hasNext ? `${what}, next` : what;
};
