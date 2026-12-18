import type { Widget } from "../api.ts";

// One viewport is 24 rows. Overflow rows retain the same height.
export const GRID_COLS = 48;
export const GRID_ROWS = 24;
export const GRID_MARGIN = 8;

/** A widget's slot as percentages of the canvas, ready for absolute positioning. */
export type Block = {
  /** The widget's id — unique within a dashboard, so it doubles as a render key. */
  id: string;
  left: number;
  top: number;
  width: number;
  height: number;
};

/**
 * Widget slots as percentage boxes. Clamped to the grid: a layout stored by an
 * older build (or a hand-edited import) could name a slot wider than the canvas,
 * and a thumbnail must not paint outside its frame.
 */
export const canvasRows = (widgets: Widget[]) =>
  Math.max(GRID_ROWS, ...widgets.map(({ layout }) => layout.y + layout.h));

export const layoutBlocks = (
  widgets: Widget[],
  cols = GRID_COLS,
  rows = canvasRows(widgets),
): Block[] =>
  widgets.map(({ id, layout }) => {
    const x = Math.min(Math.max(layout.x, 0), cols);
    const y = Math.min(Math.max(layout.y, 0), rows);
    return {
      id,
      left: (x / cols) * 100,
      top: (y / rows) * 100,
      width: (Math.min(layout.w, cols - x) / cols) * 100,
      height: (Math.min(layout.h, rows - y) / rows) * 100,
    };
  });
