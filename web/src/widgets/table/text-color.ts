/**
 * Keeps every text color in a table readable on its dark canvas.
 *
 * Text can pick up a dark color from many places: a paste from an office
 * application, an old stored document, a style in the workbook's shared style
 * table, a rich-text run, or the editor's own default. Rather than patch each
 * source, `makeTextReadable` walks any snapshot, mutation or command payload
 * and replaces every text color that is too dark (or cannot be read at all)
 * with the table's text color. Border colors are left alone: they are not text.
 *
 * No Univer imports: this also runs on stored documents before the editor loads.
 */

/** The table's normal text color, from the BattleLog design tokens. */
export const TABLE_TEXT_COLOR = "#f6f7f9";

/**
 * The lightest cell background the table uses. Contrast is measured against
 * it, because a lighter background is the harder case for light text.
 */
const TABLE_BACKGROUND = { r: 0x1c, g: 0x21, b: 0x27 };

/** WCAG's minimum contrast for large text and interface parts. */
const MIN_CONTRAST = 3;

type Rgba = { r: number; g: number; b: number; a: number };

const NAMED_COLORS: Record<string, Rgba> = {
  black: { r: 0, g: 0, b: 0, a: 1 },
  white: { r: 255, g: 255, b: 255, a: 1 },
  transparent: { r: 0, g: 0, b: 0, a: 0 },
};

const parseHex = (hex: string): Rgba | null => {
  const digits =
    hex.length === 3 || hex.length === 4
      ? hex
          .split("")
          .map((digit) => digit + digit)
          .join("")
      : hex.length === 6 || hex.length === 8
        ? hex
        : null;
  if (!digits || !/^[0-9a-f]+$/.test(digits)) return null;
  const channel = (index: number) => Number.parseInt(digits.slice(index, index + 2), 16);
  return {
    r: channel(0),
    g: channel(2),
    b: channel(4),
    a: digits.length === 8 ? channel(6) / 255 : 1,
  };
};

const parseRgbFunction = (value: string): Rgba | null => {
  const match = /^rgba?\((.*)\)$/.exec(value);
  if (!match?.[1]) return null;
  const parts = match[1].split(/[\s,/]+/).filter(Boolean);
  if (parts.length < 3 || parts.length > 4) return null;
  const channel = (part: string) =>
    part.endsWith("%") ? (Number(part.slice(0, -1)) / 100) * 255 : Number(part);
  const alpha = (part: string | undefined) =>
    part === undefined ? 1 : part.endsWith("%") ? Number(part.slice(0, -1)) / 100 : Number(part);
  const color = {
    r: channel(parts[0] ?? ""),
    g: channel(parts[1] ?? ""),
    b: channel(parts[2] ?? ""),
    a: alpha(parts[3]),
  };
  return Object.values(color).every(Number.isFinite) ? color : null;
};

/** A CSS-style color as Univer stores it, or null when it cannot be read. */
export const parseColor = (value: unknown): Rgba | null => {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  if (normalized.startsWith("#")) return parseHex(normalized.slice(1));
  return NAMED_COLORS[normalized] ?? parseRgbFunction(normalized);
};

const luminance = ({ r, g, b }: { r: number; g: number; b: number }): number => {
  const linear = (channel: number) => {
    const c = Math.min(255, Math.max(0, channel)) / 255;
    return c <= 0.040_45 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
};

/**
 * Whether a text color reads on the table. An unreadable value, a
 * see-through color and anything darker than 3:1 against the table all count
 * as unreadable: the safe answer is always the table's own text color.
 */
export const isReadableTextColor = (value: unknown): boolean => {
  const color = parseColor(value);
  if (!color || color.a < 1) return false;
  const text = luminance(color);
  const background = luminance(TABLE_BACKGROUND);
  return (Math.max(text, background) + 0.05) / (Math.min(text, background) + 0.05) >= MIN_CONTRAST;
};

type JsonRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Keys whose subtree holds colors that are not text colors. */
const NON_TEXT_KEYS = new Set(["bd", "bg"]);

/**
 * Replaces, in place, every unreadable text color under `value`, and reports
 * whether anything changed. A text color is the `cl` of a style (a cell
 * style, a shared style or a rich-text run): `{ rgb, th? }`. A theme color
 * (`th`) is dropped with it, since its shade depends on a palette we do not
 * control.
 */
export const makeTextReadable = (value: unknown, seen = new WeakSet<object>()): boolean => {
  if (typeof value !== "object" || value === null || seen.has(value)) return false;
  seen.add(value);
  // Only data: never walk into a class instance (a service, a range object).
  const prototype: unknown = Object.getPrototypeOf(value);
  if (!Array.isArray(value) && prototype !== Object.prototype && prototype !== null) return false;
  let changed = false;
  if (Array.isArray(value)) {
    for (const item of value) changed = makeTextReadable(item, seen) || changed;
    return changed;
  }
  const record = value as JsonRecord;
  if ("cl" in record && record.cl !== undefined) {
    const color = record.cl;
    if (!isRecord(color) || !isReadableTextColor(color.rgb)) {
      record.cl = { rgb: TABLE_TEXT_COLOR };
      changed = true;
    } else if ("th" in color) {
      record.cl = { rgb: color.rgb };
      changed = true;
    }
  }
  for (const [key, child] of Object.entries(record)) {
    if (key === "cl" || NON_TEXT_KEYS.has(key)) continue;
    changed = makeTextReadable(child, seen) || changed;
  }
  return changed;
};

/**
 * Gives a document's default text style a readable color, in place. Univer
 * draws a glyph that has no color of its own in the document default, and
 * without one in hard-coded black; editors (the cell editor, the formula bar)
 * routinely hold text with no color of its own.
 */
export const ensureReadableDocumentText = (snapshot: unknown): void => {
  if (!isRecord(snapshot)) return;
  const documentStyle = isRecord(snapshot.documentStyle) ? snapshot.documentStyle : {};
  snapshot.documentStyle = documentStyle;
  const textStyle = isRecord(documentStyle.textStyle) ? documentStyle.textStyle : {};
  documentStyle.textStyle = textStyle;
  const color = textStyle.cl;
  if (!isRecord(color) || !isReadableTextColor(color.rgb)) textStyle.cl = { rgb: TABLE_TEXT_COLOR };
};
