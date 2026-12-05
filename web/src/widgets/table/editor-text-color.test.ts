import { describe, expect, it } from "vitest";
import { colorUncoloredEditorText } from "./editor-text-color.ts";

const WHITE = "#f6f7f9";

describe("colorUncoloredEditorText", () => {
  it("colors the leading = of a highlighted formula", () => {
    // Univer's own runs for "=A1+1": `=` has a size but no color.
    const params = {
      body: {
        dataStream: "=A1+1",
        textRuns: [
          { st: 0, ed: 1, ts: { fs: 11 } },
          { st: 1, ed: 3, ts: { cl: { rgb: "#9dc5ff" } } },
          { st: 3, ed: 4, ts: { cl: { rgb: "#ffffff" } } },
          { st: 4, ed: 5, ts: { cl: { rgb: "#b0d0ff" } } },
        ],
      },
    };
    colorUncoloredEditorText(params, WHITE);
    expect(params.body.textRuns[0]).toEqual({ st: 0, ed: 1, ts: { fs: 11, cl: { rgb: WHITE } } });
    expect(params.body.textRuns.slice(1).map((run) => run.ts.cl?.rgb)).toEqual([
      "#9dc5ff",
      "#ffffff",
      "#b0d0ff",
    ]);
  });

  it("colors a lone = that has no runs at all", () => {
    const params = { body: { dataStream: "=", textRuns: [] as unknown[] } };
    colorUncoloredEditorText(params, WHITE);
    expect(params.body.textRuns).toEqual([{ st: 0, ed: 1, ts: { cl: { rgb: WHITE } } }]);
  });

  it("fills gaps between and after runs", () => {
    const params = {
      body: {
        dataStream: "=SUM(A1)",
        textRuns: [{ st: 5, ed: 7, ts: { cl: { rgb: "#9dc5ff" } } }],
      },
    };
    colorUncoloredEditorText(params, WHITE);
    expect(params.body.textRuns).toEqual([
      { st: 0, ed: 5, ts: { cl: { rgb: WHITE } } },
      { st: 5, ed: 7, ts: { cl: { rgb: "#9dc5ff" } } },
      { st: 7, ed: 8, ts: { cl: { rgb: WHITE } } },
    ]);
  });

  it("ignores params without a body", () => {
    expect(() => colorUncoloredEditorText(undefined, WHITE)).not.toThrow();
    expect(() => colorUncoloredEditorText({ unitId: "x" }, WHITE)).not.toThrow();
  });
});
