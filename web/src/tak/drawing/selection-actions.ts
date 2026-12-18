import type { TakItem } from "../cot.ts";
import { exportPlan, reissuePlan } from "../plans/plans.ts";
import { sendItem } from "../send.ts";

/** Plan drafts live only in this browser: TAK users and feeds can't take them. */
export const onTak = (items: TakItem[]) => items.filter((item) => !item.draft);

/** Item by item, as ATAK's lasso Send does: each recipient gets the items themselves, not a package. */
export const sendItems = (items: TakItem[], callsigns: string[]) => {
  for (const item of items) sendItem(item, callsigns);
};

/** The items as an ATAK data package, re-issued now so an importer takes them as current. */
export const selectionPackage = (items: TakItem[], name: string, now = Date.now()) =>
  exportPlan(
    reissuePlan(
      {
        id: crypto.randomUUID(),
        name,
        updated: now,
        entries: items.map(({ event }) => ({ event })),
      },
      now,
    ),
  );
