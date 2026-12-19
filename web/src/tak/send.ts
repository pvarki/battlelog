import { areaClockProblem, editEvent, ensureChild } from "./commands.ts";
import type { CotEvent, TakItem } from "./cot.ts";
import { itemPackage, sendDataPackage } from "./datapackage.ts";
import type { Sender } from "./identity.ts";
import { labelOf } from "./items.ts";
import {
  draftSendProblem,
  endsFirst,
  exportPlan,
  type Plan,
  planAccountVerified,
  reissuePlan,
  safeZipName,
} from "./plans/plans.ts";
import { childNamed } from "./protocol/cot-event.ts";
import { sendCot } from "./session.ts";

/**
 * ATAK's "Send": an item or a whole plan delivered to chosen TAK users only.
 * TAK Server routes an event carrying `<marti><dest callsign>` to those
 * contacts instead of broadcasting it, so nobody else's copy changes.
 */

/** Replaces any earlier addressing, so the event reaches only `callsigns`. */
export const setRecipients = (detail: Element, callsigns: string[]) => {
  childNamed(detail, "marti")?.remove();
  const marti = ensureChild(detail, "marti");
  for (const callsign of callsigns) {
    const dest = detail.ownerDocument.createElementNS(null, "dest");
    dest.setAttribute("callsign", callsign);
    marti.appendChild(dest);
  }
};

/** The item's latest event re-issued now and addressed to `callsigns`; the rest of its detail as it arrived. */
export const addressedEvent = (item: TakItem, callsigns: string[], now = Date.now()): CotEvent =>
  editEvent(item, (detail) => setRecipients(detail, callsigns), now);

/** The addressed copy isn't applied here: it would carry its recipients into the next ordinary edit. */
export const sendItem = (item: TakItem, callsigns: string[]) => {
  const replacement = draftSendProblem(item.uid);
  if (replacement) throw new Error(replacement);
  // Before the re-stamp: an area refused here must not use up a `mod`.
  const clock = areaClockProblem([item.event]);
  if (clock) throw new Error(clock);
  if (!sendCot(addressedEvent(item, callsigns), { local: false }))
    throw new Error("Not connected to TAK");
};

/**
 * ATAK's "send with attachments": the marker and its files in one data package,
 * filed under the marker on ATAK. The addressed CoT goes too, so a receiver
 * that doesn't import the package still gets the marker.
 */
export const sendItemWithFiles = async (
  item: TakItem,
  files: File[],
  sender: Sender,
  callsigns: string[],
) => {
  const replacement = draftSendProblem(item.uid);
  if (replacement) throw new Error(replacement);
  const packed = await Promise.all(
    files.map(async (file) => ({
      name: file.name,
      bytes: new Uint8Array(await file.arrayBuffer()),
    })),
  );
  // Before the package goes: the item inside it is stamped as the plain send is.
  const clock = areaClockProblem([item.event]);
  if (clock) throw new Error(clock);
  const event = editEvent(item, (detail) => childNamed(detail, "marti")?.remove());
  const zip = itemPackage(item, event, packed);
  await sendDataPackage(
    zip.slice(),
    `${safeZipName(labelOf(item))}.zip`,
    labelOf(item),
    sender,
    callsigns,
  );
  sendItem(item, callsigns);
};

/** The plan as a data package for `callsigns`; ATAK imports its items on receipt. */
export const sendPlan = async (plan: Plan, sender: Sender, callsigns: string[]) => {
  const clock = areaClockProblem(plan.entries.map((entry) => entry.event));
  if (clock) throw new Error(clock);
  const zip = new Uint8Array(await exportPlan(reissuePlan(endsFirst(plan))).arrayBuffer());
  if (!(await planAccountVerified(plan))) throw new Error("Plan account could not be verified");
  await sendDataPackage(zip, `${safeZipName(plan.name)}.zip`, plan.name, sender, callsigns);
};
