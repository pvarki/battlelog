/**
 * What the drone board's model hands the screen: rows that are already words. The screen only draws them, and draws
 * every string as plain text, wire text included.
 */

export type Tone = "plain" | "dimmed" | "warning" | "success";
export type Part = { text: string; tone: Tone };
/** A part of a row. */
export const part = (text: string, tone: Tone): Part => ({ text, tone });
/** One line of a list. `parts` are joined by ", " on screen. */
export type Row = { key: string; title: string; flag?: Part; parts: Part[] };
export type Group = { heading?: string; rows: Row[] };

export type Board = {
  requests: { waiting: number; groups: Group[]; empty: string };
  missions: {
    numbers: string;
    active: Row[];
    finished: Row[];
    emptyActive: string;
    emptyFinished: string;
  };
  /** null while quotas and corridors are off: UAVOps hides both pages then. */
  corridors: { live: number; running: Row[]; ended: Row[]; empty: string } | null;
  quotas: { live: number; running: Row[]; ended: Row[]; empty: string } | null;
};
