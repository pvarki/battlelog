import { describe, expect, it } from "vitest";
import {
  ensureReadableDocumentText,
  isReadableTextColor,
  makeTextReadable,
  TABLE_TEXT_COLOR,
} from "./text-color.ts";

const WHITE = { rgb: TABLE_TEXT_COLOR };

describe("isReadableTextColor", () => {
  it.each([
    "#000",
    "#000000",
    "#000000ff",
    "rgb(0,0,0)",
    "rgba(0, 0, 0, 1)",
    "black",
    "#111418",
    "#333333",
    "#555",
    "#0000ff",
    "rgb(20 20 20)",
    "transparent",
    "#ffffff80",
    "rgba(255,255,255,0.5)",
    "",
    "not a color",
    undefined,
    null,
  ])("rejects %s", (color) => {
    expect(isReadableTextColor(color)).toBe(false);
  });

  it.each([
    "#fff",
    "#f6f7f9",
    "white",
    "#9dc5ff",
    "#e35d61",
    "#ff0000",
    "#777",
    "rgb(250, 179, 96)",
  ])("accepts %s", (color) => {
    expect(isReadableTextColor(color)).toBe(true);
  });
});

describe("makeTextReadable", () => {
  it("recolors cell styles, rich-text runs and the shared style table", () => {
    const snapshot = {
      styles: { a1: { cl: { rgb: "#000000" }, bl: 1 }, ok: { cl: { rgb: "#9dc5ff" } } },
      sheets: {
        s1: {
          defaultStyle: { cl: { rgb: "#222" } },
          cellData: {
            0: {
              0: { v: "x", s: { cl: { rgb: "rgb(0,0,0)" }, fs: 11 } },
              1: {
                p: {
                  body: {
                    dataStream: "ab\r\n",
                    textRuns: [
                      { st: 0, ed: 1, ts: { cl: { rgb: "#101010" } } },
                      { st: 1, ed: 2, ts: { cl: { rgb: "#ffffff" } } },
                    ],
                  },
                },
              },
            },
          },
        },
      },
    };
    expect(makeTextReadable(snapshot)).toBe(true);
    expect(snapshot.styles.a1).toEqual({ cl: WHITE, bl: 1 });
    expect(snapshot.styles.ok.cl).toEqual({ rgb: "#9dc5ff" });
    expect(snapshot.sheets.s1.defaultStyle.cl).toEqual(WHITE);
    expect(snapshot.sheets.s1.cellData[0][0].s).toEqual({ cl: WHITE, fs: 11 });
    const runs = snapshot.sheets.s1.cellData[0][1].p.body.textRuns;
    expect(runs.map((run) => run.ts.cl)).toEqual([WHITE, { rgb: "#ffffff" }]);
  });

  it("replaces theme colors and malformed colors", () => {
    const styles = [
      { cl: { th: 1 } },
      { cl: null },
      { cl: "#000" },
      { cl: { rgb: "#fff", th: 1 } },
    ];
    makeTextReadable(styles);
    expect(styles).toEqual([{ cl: WHITE }, { cl: WHITE }, { cl: WHITE }, { cl: { rgb: "#fff" } }]);
  });

  it("leaves borders and backgrounds alone", () => {
    const style = { bg: { rgb: "#000" }, bd: { t: { s: 1, cl: { rgb: "#000" } } } };
    expect(makeTextReadable(style)).toBe(false);
    expect(style).toEqual({ bg: { rgb: "#000" }, bd: { t: { s: 1, cl: { rgb: "#000" } } } });
  });

  it("reports no change for readable or missing colors", () => {
    expect(makeTextReadable({ cellValue: { 0: { 0: { v: 1, s: { fs: 11 } } } } })).toBe(false);
    expect(makeTextReadable(undefined)).toBe(false);
    expect(makeTextReadable("#000")).toBe(false);
  });

  it("survives cyclic objects", () => {
    const style: Record<string, unknown> = { cl: { rgb: "#000" } };
    style.self = style;
    expect(makeTextReadable(style)).toBe(true);
    expect(style.cl).toEqual(WHITE);
  });
});

describe("ensureReadableDocumentText", () => {
  it("adds a readable default to a document without one", () => {
    const snapshot: Record<string, unknown> = { body: { dataStream: "=A1\r\n" } };
    ensureReadableDocumentText(snapshot);
    expect(snapshot.documentStyle).toEqual({ textStyle: { cl: WHITE } });
  });

  it("replaces a dark default and keeps the rest of the style", () => {
    const snapshot = {
      documentStyle: { pageSize: { width: 10 }, textStyle: { fs: 11, cl: { rgb: "#000" } } },
    };
    ensureReadableDocumentText(snapshot);
    expect(snapshot.documentStyle).toEqual({
      pageSize: { width: 10 },
      textStyle: { fs: 11, cl: WHITE },
    });
  });

  it("keeps a readable default", () => {
    const snapshot = { documentStyle: { textStyle: { cl: { rgb: "#9dc5ff" } } } };
    ensureReadableDocumentText(snapshot);
    expect(snapshot.documentStyle.textStyle.cl).toEqual({ rgb: "#9dc5ff" });
  });
});
