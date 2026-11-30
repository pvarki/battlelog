import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

type JournalEntry = { tag: string; when: number };

const { entries } = JSON.parse(
  readFileSync(new URL("../../drizzle/meta/_journal.json", import.meta.url), "utf8"),
) as { entries: JournalEntry[] };

// Shipped with a timestamp older than 0010, so DBs already at 0010 skipped it; 0012 repairs that.
const SHIPPED_OUT_OF_ORDER = new Set(["0011_dashboard-template-events"]);

describe("migration journal", () => {
  it("timestamps increase, or drizzle's migrator silently skips the older migration", () => {
    let newest = 0;
    for (const { tag, when } of entries) {
      if (SHIPPED_OUT_OF_ORDER.has(tag)) continue;
      expect(when, tag).toBeGreaterThan(newest);
      newest = when;
    }
  });
});
