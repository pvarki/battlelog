import { childNamed, type CotEvent } from "./cot-event.ts";

const CARD = "__uavops";

const detailOf = (event: CotEvent): Element | undefined => {
  const doc = new DOMParser().parseFromString(
    `<detail>${event.detail}</detail>`,
    "application/xml",
  );
  return doc.getElementsByTagName("parsererror").length > 0 ? undefined : doc.documentElement;
};

/**
 * `event` with the `<__uavops>` element of `held` in place of its own (added when it has none), the rest of
 * its detail as it arrived: what a phone keeps of an event whose area data loses to the copy it holds, which
 * is the event's shape and the held area data. Undefined when `held` has no such element or a detail can't
 * be read.
 */
export const withCardOf = (event: CotEvent, held: CotEvent): CotEvent | undefined => {
  const [own, theirs] = [detailOf(event), detailOf(held)];
  const card = theirs && childNamed(theirs, CARD);
  if (!own || !card) return undefined;
  const copy = own.ownerDocument.importNode(card, true);
  const replaced = childNamed(own, CARD);
  if (replaced) replaced.replaceWith(copy);
  else own.appendChild(copy);
  const serializer = new XMLSerializer();
  return {
    ...event,
    detail: Array.from(own.childNodes)
      .map((n) => serializer.serializeToString(n))
      .join(""),
  };
};
