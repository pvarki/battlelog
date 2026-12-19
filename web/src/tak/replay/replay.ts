import type { ChatMessage } from "../chat/chat.ts";
import type { TakChange, TakItem } from "../cot.ts";
import type { LayerEvents } from "../event-layers/EventLayerFeeds.tsx";
import { eventMoment } from "../event-layers/layers.ts";
import { createTakStore, DAY_MS } from "../store.ts";
import type { TrackPoint } from "../tracks.ts";

/** Past changes to the TAK picture, and the picture as it stood at any moment of them. */

/**
 * Parsed changes kept in memory, roughly 1–2 kB each with their CoT. Past it
 * the oldest go, and replay starts later than asked.
 */
export const REPLAY_MAX_CHANGES = 100_000;

export const changeTime = (change: TakChange) =>
  change.kind === "upsert" ? change.item.time : change.time;

/** [start, end] as the windows of at most 24 h that TAK's archive answers, newest first. */
export const archiveChunks = (start: number, end: number): [number, number][] => {
  const chunks: [number, number][] = [];
  for (let to = end; to > start; to -= DAY_MS) chunks.push([Math.max(to - DAY_MS, start), to]);
  return chunks;
};

const changeKey = (change: TakChange) =>
  `${change.kind}:${change.kind === "upsert" ? change.item.uid : change.uid}:${changeTime(change)}`;

/** Both lists as one in time order, without the repeats overlapping windows bring, keeping the newest `max`. */
export const mergeChanges = (
  known: TakChange[],
  added: TakChange[],
  max = REPLAY_MAX_CHANGES,
): TakChange[] => {
  const seen = new Set<string>();
  const merged = known.concat(added).filter((change) => {
    const key = changeKey(change);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return merged.sort((a, b) => changeTime(a) - changeTime(b)).slice(-max);
};

export type ReplayFrame = {
  at: number;
  items: TakItem[];
  tracks: ReadonlyMap<string, TrackPoint[]>;
};

/**
 * The picture at any moment from `changes` (in time order) on top of `seed`,
 * items unchanged since before the first of them. The live store does the
 * reducing, so replay follows its newest-wins, tombstone and track rules.
 * Moving forward applies only what's new; moving back starts over.
 */
export const createReplay = (changes: TakChange[], seed: TakItem[]) => {
  const seedRecords = seed.map((item) => ({ uid: item.uid, item }));
  let store = createTakStore();
  let applied = 0;
  let current = Number.POSITIVE_INFINITY;

  return {
    at: (at: number): ReplayFrame => {
      if (at < current) {
        store = createTakStore();
        store.restore(seedRecords, at);
        applied = 0;
      }
      current = at;
      for (; applied < changes.length; applied++) {
        const change = changes[applied] as TakChange;
        if (changeTime(change) > at) break;
        store.apply(change);
      }
      store.sweep(at);
      store.flush();
      store.takeDirty();
      return { at, items: store.getSnapshot(), tracks: store.getTracks() };
    },
  };
};

export type Replay = ReturnType<typeof createReplay>;

/** Something that happened during replay, shown on the scrubber: an observation (a BattleLog event) or a chat message. */
export type ReplayMark = { time: number; kind: "observation" | "message" };

/** BattleLog events in the shown layers as observations, chat messages as messages. */
export const replayMarks = (
  layers: ReadonlyMap<string, LayerEvents>,
  messages: ChatMessage[],
): ReplayMark[] => [
  ...[...layers.values()].flatMap((layer) =>
    layer.events.map((event) => ({ time: eventMoment(event), kind: "observation" as const })),
  ),
  ...messages.map((m) => ({ time: m.time, kind: "message" as const })),
];

/** The marks inside the span, each placed as a share (0–1) along the scrubber, in time order. */
export const marksInSpan = (
  marks: ReplayMark[],
  span: { start: number; end: number },
): (ReplayMark & { at: number })[] =>
  marks
    .filter((m) => m.time >= span.start && m.time <= span.end)
    .sort((a, b) => a.time - b.time)
    .map((m) => ({ ...m, at: (m.time - span.start) / Math.max(1, span.end - span.start) }));

// A step lands on a mark; the next step must leave it, even after a second's rounding on the slider.
const STEP_SLACK_MS = 1000;

/** The time of the next mark after `at` (or the previous one before it), or undefined at the ends. */
export const stepToMark = (marks: ReplayMark[], at: number, direction: 1 | -1) => {
  const times = marks.map((m) => m.time).sort((a, b) => a - b);
  return direction > 0
    ? times.find((t) => t > at + STEP_SLACK_MS)
    : times.findLast((t) => t < at - STEP_SLACK_MS);
};

const pad = (n: number) => String(n).padStart(2, "0");

/** `ms` as a `datetime-local` input value, in this browser's time zone. */
export const toLocalInput = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** A `datetime-local` value as epoch ms, or undefined when blank or not a date. */
export const fromLocalInput = (value: string): number | undefined => {
  const ms = value ? new Date(value).getTime() : Number.NaN;
  return Number.isNaN(ms) ? undefined : ms;
};
