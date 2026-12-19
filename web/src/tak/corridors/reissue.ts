import { BL_TAG, currentSender, type Sender } from "../identity.ts";
import {
  CORRIDOR_SHAPE,
  CORRIDOR_UID,
  MAX_CALLSIGN,
  parseCorridor,
} from "../protocol/corridor-card.ts";
import { isText } from "../protocol/corridor-text.ts";
import { childNamed, type CotEvent } from "../protocol/cot-event.ts";
import { takStore } from "../session.ts";

const DAY_MS = 86_400_000;

// The last mod this session wrote per corridor, so two writes in one second still differ.
const written = new Map<string, number>();
const MAX_WRITTEN = 1000;

/**
 * Who a corridor says wrote it: the sender's callsign with its `-BL` tag. A callsign too long for the
 * 24 characters phones take is shortened before the tag, so the tag always shows.
 */
export const byOf = (sender: Sender): string => {
  const { callsign } = sender;
  const by = callsign.endsWith(BL_TAG)
    ? `${callsign.slice(0, -BL_TAG.length).slice(0, MAX_CALLSIGN - BL_TAG.length)}${BL_TAG}`
    : callsign.slice(0, MAX_CALLSIGN);
  return isText(by, MAX_CALLSIGN) ? by : "?";
};

/**
 * The event re-issued so phones holding the corridor take it as current: phones keep the copy with the
 * later `mod`. `sender`, when given, is who the corridor says wrote it from now on. Any other event
 * comes back as the same object.
 */
export const reissueCorridor = (
  event: CotEvent,
  now = Date.now(),
  heldMod?: number,
  sender?: Sender,
): CotEvent => {
  if (event.type !== CORRIDOR_SHAPE || !CORRIDOR_UID.test(event.uid)) return event;
  const doc = new DOMParser().parseFromString(
    `<detail>${event.detail}</detail>`,
    "application/xml",
  );
  const element = childNamed(doc.documentElement, "__uavops");
  if (!element) return event;
  const attributes = Object.fromEntries(Array.from(element.attributes, (a) => [a.name, a.value]));
  // Read against its own mod, not the event's time: a writer with a slow clock must still be outdated.
  const own = parseCorridor(attributes, event.uid, event.type, Number(attributes.mod));
  if (!own) return event;

  const highest = Math.max(own.mod, heldMod ?? 0, written.get(event.uid) ?? 0);
  const mod = Math.max(Math.floor(now / 1000), highest + 1);
  written.delete(event.uid);
  written.set(event.uid, mod);
  if (written.size > MAX_WRITTEN) written.delete(written.keys().next().value as string);
  element.setAttribute("mod", String(mod));
  if (sender) element.setAttribute("by", byOf(sender));
  const serializer = new XMLSerializer();
  return {
    ...event,
    stale: Math.max(now + DAY_MS, own.t1 * 1000),
    detail: Array.from(doc.documentElement.childNodes)
      .map((n) => serializer.serializeToString(n))
      .join(""),
  };
};

/** The mod this session last wrote for the corridor: a held copy with it is this session's own. */
export const writtenMod = (uid: string): number | undefined => written.get(uid);

/**
 * `reissueCorridor`, outdating the copy this session holds of it too and crediting whoever this
 * browser writes as; ordinary events cost nothing.
 */
export const reissueHeld = (event: CotEvent, now = Date.now()): CotEvent =>
  event.type !== CORRIDOR_SHAPE || !CORRIDOR_UID.test(event.uid)
    ? event
    : reissueCorridor(
        event,
        now,
        takStore.recordOf(event.uid)?.item?.corridor?.mod,
        currentSender(),
      );
