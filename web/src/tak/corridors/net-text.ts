import { isHidden, isText } from "../protocol/corridor-text.ts";

/**
 * A feed name as OpenDefence Main's `NetText` and `Target.of` accept it, which is the rule for every feed
 * name in a published setup: the plugin refuses a setup whole for one it would not show. A port of
 * `NetText.isText`, `isFeedName`, `fold`, `reserved` and `mixesScripts`, which work on UTF-16 code units.
 */

/** The longest feed name (`Feed.MAX_NAME`). */
export const MAX_FEED_NAME = 64;

// Kotlin's `Char.isWhitespace`, which the plugin trims and folds with: the Unicode separators and
// U+0009 to U+000D and U+001C to U+001F. JavaScript's `trim()` also strips U+FEFF, which it does not.
const BLANK = /^[\p{Z}\t-\r]$/u;
export const isWhitespace = (char: string) =>
  BLANK.test(char) || (char >= "\u001c" && char <= "\u001f");

// Cyrillic and Greek letters drawn like a Latin one, each beside the Latin letter it reads as.
const LIKE_LATIN = new Map<string, string>(
  [
    // Cyrillic capitals.
    [0x0410, "A"],
    [0x0412, "B"],
    [0x0415, "E"],
    [0x0405, "S"],
    [0x0406, "I"],
    [0x0408, "J"],
    [0x041a, "K"],
    [0x041c, "M"],
    [0x041d, "H"],
    [0x041e, "O"],
    [0x0420, "P"],
    [0x0421, "C"],
    [0x0422, "T"],
    [0x0425, "X"],
    [0x0423, "Y"],
    [0x04ae, "Y"],
    [0x051a, "Q"],
    [0x051c, "W"],
    [0x04c0, "I"],
    [0x0474, "V"],
    [0x04ba, "H"],
    // Cyrillic small letters.
    [0x0430, "a"],
    [0x0435, "e"],
    [0x043e, "o"],
    [0x0440, "p"],
    [0x0441, "c"],
    [0x0443, "y"],
    [0x0445, "x"],
    [0x0455, "s"],
    [0x0456, "i"],
    [0x0458, "j"],
    [0x04bb, "h"],
    [0x051b, "q"],
    [0x051d, "w"],
    [0x04cf, "l"],
    [0x04af, "y"],
    [0x0501, "d"],
    [0x0475, "v"],
    // Greek capitals.
    [0x0391, "A"],
    [0x0392, "B"],
    [0x0395, "E"],
    [0x0396, "Z"],
    [0x0397, "H"],
    [0x0399, "I"],
    [0x039a, "K"],
    [0x039c, "M"],
    [0x039d, "N"],
    [0x039f, "O"],
    [0x03a1, "P"],
    [0x03a4, "T"],
    [0x03a5, "Y"],
    [0x03a7, "X"],
    [0x03f9, "C"],
    [0x037f, "J"],
    // Greek small letters.
    [0x03b1, "a"],
    [0x03b9, "i"],
    [0x03ba, "k"],
    [0x03bd, "v"],
    [0x03bf, "o"],
    [0x03c1, "p"],
    [0x03c5, "u"],
    [0x03c7, "x"],
    [0x03f2, "c"],
    [0x03f3, "j"],
  ].map(([code, letter]) => [String.fromCharCode(code as number), letter as string]),
);

// The Latin letter a character is drawn like, else the character: fullwidth ASCII by its offset, the
// Kelvin and Angstrom signs, and the letters above.
const latin = (c: string): string => {
  const code = c.charCodeAt(0);
  if (code >= 0xff01 && code <= 0xff5e) return String.fromCharCode(code - 0xfee0);
  if (code === 0x212a) return "K";
  if (code === 0x212b) return "\u00c5";
  return LIKE_LATIN.get(c) ?? c;
};

/**
 * A name as lookalikes compare, never shown: spaces and hidden characters dropped, each Cyrillic, Greek,
 * fullwidth or letterlike letter drawn like a Latin one taken as that letter, then lower-cased. Two names
 * that fold alike are lookalikes.
 */
export const fold = (name: string): string => {
  let key = "";
  for (let i = 0; i < name.length; i++) {
    const c = name.charAt(i);
    if (!isWhitespace(c) && !isHidden(c.charCodeAt(0))) key += latin(c);
  }
  return key.toLowerCase();
};

/**
 * A name as the plugin's reserved-name check compares it, whole, never shown: stricter than `fold`, which it
 * starts from. Then compatibility-decomposed (NFKD); a dotted or dotless i, an l and a 1 taken as i, and a 0
 * as o; and every character but an ASCII letter or digit dropped. `Direct.`, `D i r e c t`, `Dírect`,
 * `DİRECT` and `DlRECT` all read `direct`; `Directorate` does not.
 */
export const reserved = (name: string): string => {
  let key = "";
  const text = fold(name).normalize("NFKD");
  for (let i = 0; i < text.length; i++) {
    const letter = latin(text.charAt(i)).toLowerCase();
    if (letter === "\u0131" || letter === "l" || letter === "1") key += "i";
    else if (letter === "0") key += "o";
    else if (/^[a-z0-9]$/.test(letter)) key += letter;
  }
  return key;
};

type Script = "latin" | "cyrillic" | "greek";

// Told by the ranges of their Unicode blocks, as the plugin tells them. Latin: Basic Latin to IPA Extensions,
// the phonetic extensions, Extended Additional, C, D and E, fullwidth letters, and the Kelvin and Angstrom
// signs. Greek: Greek, Greek Extended and the Ohm sign. Cyrillic: Cyrillic, its supplement and Extended A, B
// and C. Only letters are asked.
const scriptOf = (code: number): Script | undefined => {
  const within = (...ranges: [number, number][]) =>
    ranges.some(([from, to]) => code >= from && code <= to);
  if (
    within(
      [0x0000, 0x02af],
      [0x1d00, 0x1dbf],
      [0x1e00, 0x1eff],
      [0x2c60, 0x2c7f],
      [0xa720, 0xa7ff],
      [0xab30, 0xab6f],
      [0xff21, 0xff3a],
      [0xff41, 0xff5a],
      [0x212a, 0x212b],
    )
  )
    return "latin";
  if (within([0x0370, 0x03ff], [0x1f00, 0x1fff], [0x2126, 0x2126])) return "greek";
  if (within([0x0400, 0x052f], [0x1c80, 0x1c8f], [0x2de0, 0x2dff], [0xa640, 0xa69f]))
    return "cyrillic";
  return undefined;
};

const LETTER = /^\p{L}$/u;

/** Whether the text has letters from two or more of the Latin, Cyrillic and Greek scripts. */
export const mixesScripts = (text: string): boolean => {
  let seen: Script | undefined;
  for (let i = 0; i < text.length; i++) {
    if (!LETTER.test(text.charAt(i))) continue;
    const script = scriptOf(text.charCodeAt(i));
    if (!script) continue;
    if (seen && script !== seen) return true;
    seen = script;
  }
  return false;
};

// The plugin's own source words, as `reserved` reads them: after the table above, which it reads.
const SOURCE_WORDS = new Set(["Direct", "Suoraan", "Local", "Paikallinen"].map(reserved));

/**
 * Whether a feed name is one the plugin shows in Send to… and the Inbox (`Target.of(FEED, name)`): 1 to 64
 * visible characters by the family's text rule, no letters from two of the Latin, Cyrillic and Greek scripts,
 * and not one of the plugin's own source words, Direct and Local in English or Finnish, in any spelling that
 * reads like them.
 */
export const isFeedName = (name: string): boolean =>
  isText(name, MAX_FEED_NAME) && !mixesScripts(name) && !SOURCE_WORDS.has(reserved(name));
