import type { TakItem } from "../cot.ts";
import { hasPosition, sidcOf, type UnitStatus, unitStatusOf } from "../items.ts";

/** A unit's 2525 status; undefined for people, shapes and anything else that isn't a unit. */
export const unitStatusOfItem = (item: TakItem): UnitStatus | undefined =>
  item.type.startsWith("a-") && !item.team ? unitStatusOf(sidcOf(item) ?? "") : undefined;

/** A single point, not an ellipse: it can be moved, and where it has been is a track. */
export const isPointItem = (item: TakItem) => item.geometry.type === "Point" && !item.ellipse;

export type ActionContext = {
  /** Why the item can't be changed from here, or undefined when it can. */
  readOnlyReason: string | undefined;
  /** The user's callsign, which uploads are credited to. */
  callsign: string | null | undefined;
  /** Edits are staged in a plan; photos go straight to TAK, so they wait for it to close. */
  planActive: boolean;
  /** Who this browser writes to TAK as; undefined without a callsign. */
  clientUid: string | undefined;
  /** How many missions (Data Sync feeds) the item could be added to. */
  missionCount: number;
};

/** What the details panel offers for an item. Plan drafts exist only in this browser, so nothing that reaches TAK applies to them. */
export const itemActions = (item: TakItem, ctx: ActionContext) => {
  const writable = !ctx.readOnlyReason;
  const unitStatus = unitStatusOfItem(item);
  const actions = {
    edit: writable,
    send: !item.draft,
    /** Whether Send to… offers Data Sync feeds. */
    addToFeed: !!ctx.clientUid && !item.draft && ctx.missionCount > 0,
    attachPhoto: !!ctx.callsign && writable && !ctx.planActive && !item.draft,
    log: !item.draft,
    exportTrack: isPointItem(item) && !item.draft,
    markDestroyed: !!unitStatus && writable && unitStatus !== "destroyed",
    delete: writable,
  };
  return actions;
};

export type ItemActions = ReturnType<typeof itemActions>;

/** A connected TAK user (ATAK, WinTAK, iTAK), not a marker or a shape. */
export const isTakUser = (item: TakItem) => !!item.team;

export type ItemSlot = "send" | "chat" | "centre" | "edit" | "follow";

/** The three buttons before More, in the same places for every item; the first is filled. */
export const itemSlots = (item: TakItem): [ItemSlot, ItemSlot, ItemSlot] =>
  isTakUser(item) ? ["chat", "centre", "follow"] : ["send", "centre", "edit"];

export type MoreAction =
  | "follow"
  | "move"
  | "bloodhound"
  | "rings"
  | "bullseye"
  | "send"
  | "attachPhoto"
  | "log"
  | "exportTrack"
  | "markDestroyed"
  | "delete";

/** What the More menu lists, in order, Delete last; anything already a button is left out. */
export const moreActions = (
  item: TakItem,
  actions: ItemActions,
  extra: { canMove: boolean; bloodhound: boolean; rings?: boolean },
): MoreAction[] => {
  const slots: readonly string[] = itemSlots(item);
  const offered: Record<MoreAction, boolean> = {
    follow: hasPosition(item),
    move: extra.canMove && actions.edit,
    bloodhound: extra.bloodhound,
    rings: !!extra.rings,
    bullseye: !!extra.rings,
    send: actions.send,
    attachPhoto: actions.attachPhoto,
    log: actions.log,
    exportTrack: actions.exportTrack,
    markDestroyed: actions.markDestroyed,
    delete: actions.delete,
  };
  return (Object.keys(offered) as MoreAction[]).filter((a) => offered[a] && !slots.includes(a));
};
