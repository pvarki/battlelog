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
  /** Who this browser writes to TAK as; undefined without a callsign. */
  clientUid: string | undefined;
  /** How many missions (Data Sync feeds) the item could be added to. */
  missionCount: number;
  /** Whether the area tool is on: with plugins support or the areas setting off, an area has no edits of its own. */
  areaTool: boolean;
};

/**
 * Whether the item may be deleted from TAK, or taken out of a feed. An area never is: phones that hold it
 * plan flights in it, some follow only a feed, and ending it is the only way to finish one.
 */
export const deletable = (item: Pick<TakItem, "corridor">) => !item.corridor;

/**
 * What the details panel offers for an item. A draft can be sent to chosen
 * people, as ATAK's Send; feeds, logs and tracks need a copy TAK already has.
 * Photos are kept with the local draft, so they follow edit permission.
 */
export const itemActions = (item: TakItem, ctx: ActionContext) => {
  const writable = !ctx.readOnlyReason;
  const unitStatus = unitStatusOfItem(item);
  // A corridor's remarks are written by its form: the generic editor and photos would overwrite them.
  const ownEdits = !!item.corridor;
  const actions = {
    edit: writable && !ownEdits,
    send: true,
    /** Whether Send to… offers Data Sync feeds. */
    addToFeed: !!ctx.clientUid && !item.draft && ctx.missionCount > 0,
    attachPhoto: !!ctx.callsign && writable && !ownEdits,
    log: !item.draft,
    areaEdits: !!item.corridor && ctx.areaTool,
    exportTrack: isPointItem(item) && !item.draft,
    markDestroyed: !!unitStatus && writable && unitStatus !== "destroyed",
    delete: writable && deletable(item),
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
  | "rangeBearing"
  | "bloodhound"
  | "rings"
  | "bullseye"
  | "send"
  | "attachPhoto"
  | "log"
  | "exportTrack"
  | "markDestroyed"
  | "delete";

/** What the workspace can do for an item beyond its own flags; tools not offered are left out. */
export type ActionExtra = {
  canMove: boolean;
  bloodhound: boolean;
  /** An R&B line measured from the item. */
  rangeBearing?: boolean;
  /** Range rings or a bullseye on it, as a card beside it. */
  rings?: boolean;
  /** Its track can be switched on and off. */
  track?: boolean;
};

const offeredActions = (
  item: TakItem,
  actions: ItemActions,
  extra: ActionExtra,
): Record<MoreAction, boolean> => {
  const positioned = hasPosition(item);
  return {
    follow: positioned,
    move: extra.canMove && actions.edit,
    rangeBearing: positioned && !!extra.rangeBearing,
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
};

/** What the More menu lists, in order, Delete last; anything already a button is left out. */
export const moreActions = (
  item: TakItem,
  actions: ItemActions,
  extra: ActionExtra,
): MoreAction[] => {
  const slots: readonly string[] = itemSlots(item);
  const offered = offeredActions(item, actions, extra);
  return (Object.keys(offered) as MoreAction[]).filter((a) => offered[a] && !slots.includes(a));
};

export type RingAction = "details" | "chat" | "track" | MoreAction;

/**
 * ATAK's radial menu, one level, eight places clockwise from the top. Each
 * action keeps its place across item types, so the hand learns it; an action
 * that doesn't apply leaves its place empty rather than letting others move up.
 */
const RING: Record<"marker" | "user" | "shape", readonly (RingAction | null)[]> = {
  marker: ["details", "send", "move", "rangeBearing", "rings", "bloodhound", "follow", "delete"],
  user: ["details", "chat", null, "rangeBearing", "track", "bloodhound", "follow", null],
  shape: ["details", "send", "move", "rangeBearing", null, null, null, "delete"],
};

/** The ring's eight places for an item: an action, or undefined where none applies. */
export const ringActions = (
  item: TakItem,
  actions: ItemActions,
  extra: ActionExtra,
): (RingAction | undefined)[] => {
  const offered: Record<RingAction, boolean> = {
    ...offeredActions(item, actions, extra),
    details: true,
    chat: isTakUser(item) && !!item.callsign,
    track: isPointItem(item) && !!extra.track,
  };
  const layout = isTakUser(item) ? RING.user : isPointItem(item) ? RING.marker : RING.shape;
  return layout.map((action) => (action && offered[action] ? action : undefined));
};
