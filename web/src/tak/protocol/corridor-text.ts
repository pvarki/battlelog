// A port of the UAVOps plugin's core/Text.kt, which works on UTF-16 code units: the same text is
// accepted or refused on both sides.
const MARK = /^\p{M}$/u;
const REFUSED = /^(?:\p{Cc}|\p{Cf}|\p{Zl}|\p{Zp}|\p{Co}|\p{Cn})$/u;
// Every space separator, the no-break ones too: Kotlin's Char.isWhitespace on the JVM is Java's isWhitespace
// or isSpaceChar, and isSpaceChar counts all of Zs. Zl, Zp and the controls are refused before this matters.
const SPACE = /^\p{Zs}$/u;

const isSurrogate = (code: number) => code >= 0xd800 && code <= 0xdfff;
const isNoncharacter = (code: number) =>
  (code >= 0xfdd0 && code <= 0xfdef) || code === 0xfffe || code === 0xffff;
// What draws nothing and is not a format character.
export const isHidden = (code: number) =>
  code === 0x034f ||
  (code >= 0x115f && code <= 0x1160) ||
  (code >= 0x17b4 && code <= 0x17b5) ||
  (code >= 0x180b && code <= 0x180f) ||
  code === 0x2800 ||
  code === 0x3164 ||
  (code >= 0xfe00 && code <= 0xfe0f) ||
  code === 0xffa0 ||
  code === 0xfffc;

/** The family's text rule: BMP characters only, nothing hidden, controlling or `|`, a visible one at least. */
export const isText = (s: string, max: number): boolean => {
  if (s.length === 0 || s.length > max) return false;
  let run = 0;
  let visible = false;
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    const c = s[i] as string;
    if (
      c === "|" ||
      isSurrogate(code) ||
      REFUSED.test(c) ||
      isNoncharacter(code) ||
      isHidden(code)
    ) {
      return false;
    }
    if (MARK.test(c)) {
      run++;
      if (i === 0 || run > 2) return false;
    } else {
      run = 0;
      if (!SPACE.test(c)) visible = true;
    }
  }
  return visible;
};
