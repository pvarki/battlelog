/** A setting as the Settings search lists it: where it lives and what it is now. */
export type SettingEntry = {
  label: string;
  /** The section or page it belongs to, also searched. */
  where: string;
  value?: string;
  keywords?: string[];
};

const fold = (s: string) => s.toLocaleLowerCase("en").normalize("NFD").replace(/\p{M}/gu, "");

/** Entries holding every word of the query, in any order, in label, place, value or keywords. */
export const searchSettings = <T extends SettingEntry>(entries: T[], query: string): T[] => {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return entries;
  return entries.filter((entry) => {
    const text = fold(
      [entry.label, entry.where, entry.value ?? "", ...(entry.keywords ?? [])].join(" "),
    );
    return words.every((word) => text.includes(word));
  });
};
