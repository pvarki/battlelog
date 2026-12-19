/** A piece of remarks text, `tag` when it is a hashtag. */
export type RemarksPart = { text: string; tag?: boolean };

/**
 * ATAK's tokeniser (HashtagUtils.extractTags): a tag runs from a `#` to the
 * next space, `#` included, so punctuation and newlines stay in it.
 */
export const remarksParts = (remarks: string): RemarksPart[] =>
  remarks.split(" ").flatMap((word, i) => {
    const space = i > 0 ? [{ text: " " }] : [];
    const at = word.indexOf("#");
    if (at < 0 || word.length - at < 2) return [...space, { text: word }];
    return [...space, { text: word.slice(0, at) }, { text: word.slice(at), tag: true }];
  });

export const tagKey = (tag: string) => tag.toLowerCase();

/** The item's tags, once each ignoring case, in the first spelling used. */
export const hashtagsOf = (remarks: string | undefined): string[] => {
  const tags = new Map<string, string>();
  for (const part of remarksParts(remarks ?? ""))
    if (part.tag && !tags.has(tagKey(part.text))) tags.set(tagKey(part.text), part.text);
  return [...tags.values()];
};

/** ATAK's HashtagUtils.validateTag: `#` added when missing, spaces dropped; "" when there is no tag. */
export const validateTag = (input: string): string => {
  const tag = input.trim().replaceAll(" ", "");
  if (tag === "" || tag === "#") return "";
  return tag.startsWith("#") ? tag : `#${tag}`;
};

/** As ATAK's MapItem.setHashtags writes new tags: appended to the remarks after a space, once each ignoring case. */
export const addTags = (remarks: string, tags: readonly string[]): string => {
  const has = new Set(hashtagsOf(remarks).map(tagKey));
  let next = remarks.trim();
  for (const tag of tags) {
    if (!tag || has.has(tagKey(tag))) continue;
    has.add(tagKey(tag));
    next = next ? `${next} ${tag}` : tag;
  }
  return next;
};

export type TagGroup<T> = { key: string; label: string; items: T[] };

/** ATAK's Hashtags overlay: every tag on the picture with its items, alphabetically. */
export const tagGroups = <T extends { remarks?: string }>(items: readonly T[]): TagGroup<T>[] => {
  const groups = new Map<string, TagGroup<T>>();
  for (const item of items)
    for (const tag of hashtagsOf(item.remarks)) {
      const key = tagKey(tag);
      const group = groups.get(key) ?? { key, label: tag, items: [] };
      group.items.push(item);
      groups.set(key, group);
    }
  return [...groups.values()].sort((a, b) => a.key.localeCompare(b.key));
};

/** A sticky tag and whether it is on, as ATAK keeps them per device. */
export type StickyTag = { tag: string; on: boolean };

export const stickyOn = (sticky: readonly StickyTag[]) =>
  sticky.filter((s) => s.on).map((s) => s.tag);
