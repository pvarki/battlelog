import { useStoredSetting } from "../../stored-setting.ts";
import { editEvent, setRemarks, withDetail } from "../commands.ts";
import type { CotEvent, TakItem } from "../cot.ts";
import { childNamed } from "../protocol/cot-event.ts";
import { addTags, hashtagsOf, type StickyTag, tagKey } from "./hashtags.ts";

const addToRemarks = (tags: readonly string[]) => (detail: Element) =>
  setRemarks(detail, addTags(childNamed(detail, "remarks")?.textContent ?? "", tags));

/** ATAK's sticky hashtags: a new item of mine carries the tags that are on. */
export const withStickyTags = (event: CotEvent, tags: readonly string[]): CotEvent =>
  tags.length ? withDetail(event, addToRemarks(tags)) : event;

/** The items re-sent with `tag` added to their remarks; those that have it already are left alone. */
export const tagEvents = (items: readonly TakItem[], tag: string, now = Date.now()): CotEvent[] =>
  items
    .filter((item) => !hashtagsOf(item.remarks).some((t) => tagKey(t) === tagKey(tag)))
    .map((item) => editEvent(item, addToRemarks([tag]), now));

/** Per browser, as ATAK keeps sticky tags per device. */
export const useStickyTags = () =>
  useStoredSetting<StickyTag[]>({ key: "battlelog.tak.stickyTags", defaultValue: [] });
