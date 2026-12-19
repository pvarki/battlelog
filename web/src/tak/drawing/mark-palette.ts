import { useStoredSetting } from "../../stored-setting.ts";
import type { NewMarker } from "./new-items.ts";
import {
  type Affiliation,
  AFFILIATIONS,
  type CatalogueSymbol,
  choiceOf,
  cotTypeOf,
  QUICK_SYMBOLS,
  sidcOf,
} from "./symbol-catalogue.ts";

/**
 * What a marker looks like before it has a name and a place: ATAK's point
 * dropper palettes (spot map, 2525, icon sets) as one value, kept as plain JSON
 * so favourites and recents can be stored.
 */
export type Mark =
  | { kind: "spot"; color: string }
  | { kind: "symbol"; sidc: string; label?: string }
  | { kind: "icon"; path: string; type?: string };

/** ATAK's spot map colours. */
export const SPOT_COLORS: { color: string; label: string }[] = [
  { color: "#ffffff", label: "White" },
  { color: "#ffff00", label: "Yellow" },
  { color: "#ff7700", label: "Orange" },
  { color: "#ff0000", label: "Red" },
  { color: "#ff00ff", label: "Magenta" },
  { color: "#0000ff", label: "Blue" },
  { color: "#00ffff", label: "Cyan" },
  { color: "#00ff00", label: "Green" },
  { color: "#000000", label: "Black" },
];

export const DEFAULT_MARK: Mark = { kind: "spot", color: "#ffff00" };

export const symbolMark = (
  symbol: CatalogueSymbol,
  affiliation: Affiliation,
  label?: string,
  headquarters = false,
): Mark => ({
  kind: "symbol",
  sidc: sidcOf({ symbol, affiliation, echelon: "none", status: "present", headquarters }),
  ...(label && { label }),
});

/** Today's 20 quick symbols; one without an affiliation is placed as a friend, as the old picker started. */
export const SEED_FAVOURITES: Mark[] = QUICK_SYMBOLS.map((q) =>
  symbolMark(q.symbol, q.affiliation ?? "f", q.label, q.headquarters),
);

/** "Armor/Armored/… – Reconnaissance/Cavalry/Scout" as "Armor – Reconnaissance": short enough for a tile. */
export const shortSymbolName = (name: string) =>
  name
    .split(" – ")
    .map((part) => (part.replace(/\s*\([^)]*\)/g, "").split("/")[0] ?? part).trim())
    .join(" – ");

const fileLabel = (path: string) => (path.split("/").pop() ?? path).replace(/\.\w+$/, "");

export const markLabel = (mark: Mark): string => {
  if (mark.kind === "spot")
    return `${SPOT_COLORS.find((s) => s.color === mark.color)?.label ?? mark.color} spot`;
  if (mark.kind === "icon") return fileLabel(mark.path);
  if (mark.label) return mark.label;
  const choice = choiceOf(mark.sidc);
  return choice
    ? `${AFFILIATIONS[choice.affiliation].label} ${shortSymbolName(choice.symbol.name).toLowerCase()}`
    : mark.sidc;
};

/** Same look, whatever the label says. */
export const markKey = (mark: Mark) =>
  mark.kind === "spot"
    ? `spot:${mark.color}`
    : mark.kind === "icon"
      ? `icon:${mark.path}`
      : `symbol:${mark.sidc}`;

/** The look half of a new marker. */
export const markerLook = (mark: Mark): Pick<NewMarker, "kind" | "color" | "icon" | "symbol"> => {
  if (mark.kind === "spot") return { kind: "spot", color: mark.color };
  if (mark.kind === "icon")
    return { kind: "icon", color: "", icon: { path: mark.path, type: mark.type } };
  const choice = choiceOf(mark.sidc);
  return {
    kind: "symbol",
    color: "",
    symbol: { sidc: mark.sidc, type: choice ? cotTypeOf(choice) : "a-u-G" },
  };
};

const isMark = (value: unknown): value is Mark => {
  const m = value as Partial<Record<string, unknown>> | null;
  if (!m || typeof m !== "object") return false;
  if (m.kind === "spot") return typeof m.color === "string" && /^#[0-9a-f]{6}$/i.test(m.color);
  if (m.kind === "icon") return typeof m.path === "string";
  return m.kind === "symbol" && typeof m.sidc === "string" && !!choiceOf(m.sidc);
};

/** Stored marks that still make sense (edited settings file, a symbol dropped from the catalogue). */
export const marksOf = (stored: unknown[]): Mark[] => stored.filter(isMark);

export const MAX_RECENT = 12;

/** The mark first, without its earlier copy. */
export const withRecent = (recent: Mark[], mark: Mark): Mark[] =>
  [mark, ...recent.filter((m) => markKey(m) !== markKey(mark))].slice(0, MAX_RECENT);

export const toggledFavourite = (favourites: Mark[], mark: Mark): Mark[] =>
  favourites.some((m) => markKey(m) === markKey(mark))
    ? favourites.filter((m) => markKey(m) !== markKey(mark))
    : [...favourites, mark];

export const useFavouriteMarks = () => {
  const [stored, setStored] = useStoredSetting<unknown[]>({
    key: "battlelog.tak.markFavourites",
    defaultValue: SEED_FAVOURITES,
  });
  return [marksOf(stored), setStored as (marks: Mark[]) => void] as const;
};

export const useRecentMarks = () => {
  const [stored, setStored] = useStoredSetting<unknown[]>({
    key: "battlelog.tak.markRecent",
    defaultValue: [],
  });
  const recent = marksOf(stored);
  return [recent, (mark: Mark) => setStored(withRecent(recent, mark))] as const;
};

export type PaletteTab = "favourites" | "recent" | "spot" | "2525" | `set:${string}`;

/** Where the palette opens, and the affiliation its 2525 tiles are drawn in. */
export const usePaletteState = () =>
  useStoredSetting<{ tab: PaletteTab; affiliation: Affiliation }>({
    key: "battlelog.tak.markPalette",
    defaultValue: { tab: "favourites", affiliation: "h" },
  });
