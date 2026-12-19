type Rect = { x: number; y: number; w: number; h: number };

/**
 * First slot a `size`-shaped widget fits, scanned in reading order
 * (top-left to bottom-right), or null when the canvas has no room.
 *
 * On a collision the
 * scan jumps x past the blocker's right edge rather than stepping by one: any
 * x before that edge still overlaps the same blocker, so nothing is skipped.
 *
 * ponytail: linear scan, recomputed per placement. If a drag-from-palette drop
 * preview ever calls this per pointer-move, switch to an occupancy bitmap.
 */
export const firstFreeSlot = (
  taken: Rect[],
  size: { w: number; h: number },
  cols: number,
  rows: number,
): { x: number; y: number } | null => {
  if (size.w > cols || size.h > rows) return null;
  // A free rectangle can first appear only at the top or below another rectangle.
  const starts = [...new Set([0, ...taken.map((slot) => slot.y + slot.h)])].sort((a, b) => a - b);
  for (const y of starts) {
    if (y + size.h > rows) break;
    let x = 0;
    while (x + size.w <= cols) {
      const blocker = taken.find(
        (t) => x < t.x + t.w && x + size.w > t.x && y < t.y + t.h && y + size.h > t.y,
      );
      if (!blocker) return { x, y };
      x = blocker.x + blocker.w;
    }
  }
  return null;
};

/**
 * A slot for each size in turn, each seeing the ones before it: the first gap
 * that fits, else below everything. `below` counts those ending under `minRows`,
 * the canvas as it was.
 */
export const placeAll = (
  taken: Rect[],
  sizes: { w: number; h: number }[],
  cols: number,
  minRows: number,
): { slots: Rect[]; below: number } => {
  const all = [...taken];
  for (const { w, h } of sizes) {
    const bottom = Math.max(0, ...all.map((slot) => slot.y + slot.h));
    const found = firstFreeSlot(all, { w, h }, cols, Math.max(minRows, bottom));
    all.push({ ...(found ?? { x: 0, y: bottom }), w, h });
  }
  const slots = all.slice(taken.length);
  return { slots, below: slots.filter((slot) => slot.y + slot.h > minRows).length };
};
