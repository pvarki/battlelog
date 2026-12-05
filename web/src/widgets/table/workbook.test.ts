import { describe, expect, test } from "vitest";
import {
  compactWorkbookSnapshot,
  diffSourceCellData,
  documentFromWorkbookSnapshot,
  emptyTableDocument,
  externalFormulasForDocument,
  externalSourceIdsForDocument,
  externalSourceSheetName,
  hydrateWorkbookSnapshot,
  parseTableDocument,
  runtimeWorkbookId,
  sourceSheetId,
  TABLE_DOCUMENT_VERSION,
  TABLE_SHEET_ID,
  TABLE_WORKBOOK_ID,
  type UniverTableDoc,
  withoutFormulaResults,
} from "./workbook.ts";

const options = {
  title: "Operations",
  rowCount: 40,
  columnCount: 8,
  hideRowNumbers: false,
  hideColumnHeaders: true,
  columns: [{ id: "A" }, { id: "B" }, { id: "C" }],
};

describe("Univer table document", () => {
  test("keeps only the configured first sheet and sparse information", () => {
    const compact = compactWorkbookSnapshot({
      id: "workbook-1",
      name: "Operations",
      appVersion: "1.0.4",
      locale: "en-US",
      styles: { styled: { bl: 1 } },
      resources: { drawing: "removed" },
      sheetOrder: ["main", "other"],
      sheets: {
        main: {
          id: "main",
          rowCount: 500,
          columnCount: 26,
          scrollTop: 200,
          cellData: {
            0: { 0: { v: "Vehicle" }, 1: { v: "" }, 2: { v: "", s: "styled" } },
            7: { 3: { f: "=SUM(A1:A2)", v: 4 } },
            9: { 0: { v: null, t: 2 } },
          },
          rowData: { 7: { h: 32 } },
          columnData: { 2: { w: 160 } },
        },
        other: {
          id: "other",
          cellData: { 0: { 0: { v: "must not persist" } } },
        },
      },
    });

    expect(compact.sheetOrder).toEqual(["main"]);
    expect(compact.resources).toBeUndefined();
    expect(compact.sheets).toEqual({
      main: expect.objectContaining({
        id: "main",
        cellData: {
          0: { 0: { v: "Vehicle" }, 2: { v: "", s: "styled" } },
          7: { 3: { f: "=SUM(A1:A2)", v: 4 } },
        },
        rowData: { 7: { h: 32 } },
        columnData: { 2: { w: 160 } },
      }),
    });
    const main = (compact.sheets as Record<string, Record<string, unknown>>).main;
    expect(main?.rowCount).toBeUndefined();
    expect(main?.columnCount).toBeUndefined();
    expect(main?.scrollTop).toBeUndefined();
  });

  test("retains numeric values including zero", () => {
    const compact = compactWorkbookSnapshot({
      sheets: { main: { cellData: { 0: { 0: { t: 2, v: 0 }, 1: { t: 2, v: 42 } } } } },
      sheetOrder: ["main"],
    });

    expect(compact.sheets).toEqual({
      main: expect.objectContaining({ cellData: { 0: { 0: { t: 2, v: 0 }, 1: { t: 2, v: 42 } } } }),
    });
  });

  test("gets visible row and column dimensions from widget settings", () => {
    const hydrated = hydrateWorkbookSnapshot(emptyTableDocument(), options);
    const sheet = (hydrated.sheets as Record<string, Record<string, unknown>>)[TABLE_SHEET_ID];

    expect(hydrated.name).toBe("Operations");
    expect(sheet).toMatchObject({
      id: TABLE_SHEET_ID,
      rowCount: 40,
      columnCount: 8,
      rowHeader: { width: 46, hidden: 0 },
      columnHeader: { height: 24, hidden: 1 },
      defaultStyle: { cl: { rgb: "#f6f7f9" } },
      cellData: {},
    });
  });

  test("migrates a legacy rows payload on first Univer save", () => {
    const legacy = parseTableDocument({
      rows: [{ A: "Radio", B: "5", C: "=B1*10" }, {}, { A: "Vehicle" }],
    });
    const hydrated = hydrateWorkbookSnapshot(legacy, options);
    const saved = documentFromWorkbookSnapshot(hydrated);

    expect(saved.version).toBe(TABLE_DOCUMENT_VERSION);
    expect(saved.snapshot.sheets).toEqual({
      main: expect.objectContaining({
        cellData: {
          0: { 0: { v: "Radio" }, 1: { v: "5" }, 2: { f: "=B1*10" } },
          2: { 0: { v: "Vehicle" } },
        },
      }),
    });
  });

  test("uses legacy column ids while converting an older configured table", () => {
    const legacy = parseTableDocument({ rows: [{ item: "Battery", quantity: "8" }] });
    const hydrated = hydrateWorkbookSnapshot(legacy, {
      ...options,
      columns: [{ id: "item" }, { id: "quantity" }],
    });
    const main = (hydrated.sheets as Record<string, Record<string, unknown>>).main;

    expect(main?.cellData).toEqual({ 0: { 0: { v: "Battery" }, 1: { v: "8" } } });
  });

  test("migrates an external formula to a native formula with a hidden source sheet", () => {
    const sourceId = "01a1282b-36b7-74f2-83fc-cedfbc75465b";
    const formula = `=!${sourceId}:SUM(A1:A2)`;
    const referenced = parseTableDocument({
      version: TABLE_DOCUMENT_VERSION,
      snapshot: {
        sheets: { main: { cellData: { 0: { 0: { v: "4" } }, 1: { 0: { v: "8" } } } } },
        sheetOrder: ["main"],
      },
    });
    const legacyReference = parseTableDocument({
      version: TABLE_DOCUMENT_VERSION,
      snapshot: { sheets: { main: { cellData: { 0: { 0: { v: 12 } } } } }, sheetOrder: ["main"] },
      externalFormulas: { "0:0": formula },
    });

    expect(externalFormulasForDocument(legacyReference)).toEqual({ "0:0": formula });
    expect(externalSourceIdsForDocument(legacyReference)).toEqual([sourceId]);

    const sourceSheetName = externalSourceSheetName(sourceId);
    const hydrated = hydrateWorkbookSnapshot(legacyReference, options, [
      { sheetName: sourceSheetName, eventId: sourceId, document: referenced },
    ]);
    const sheet = (hydrated.sheets as Record<string, Record<string, unknown>>).main;
    expect(sheet?.cellData).toEqual({
      0: {
        0: {
          f: `=SUM(${sourceSheetName}!A1:A2)`,
          s: { cl: { rgb: "#f6f7f9" } },
        },
      },
    });
    expect(hydrated.sheetOrder).toEqual([TABLE_SHEET_ID, sourceSheetId(sourceId)]);
    expect(
      (hydrated.sheets as Record<string, Record<string, unknown>>)[sourceSheetId(sourceId)],
    ).toEqual(
      expect.objectContaining({
        id: sourceSheetId(sourceId),
        name: sourceSheetName,
        hidden: 2,
        rowCount: 500,
        columnCount: 26,
        cellData: { 0: { 0: { v: "4" } }, 1: { 0: { v: "8" } } },
      }),
    );

    const saved = documentFromWorkbookSnapshot(
      hydrated,
      externalSourceIdsForDocument(legacyReference),
    );
    expect(saved.externalFormulas).toBeUndefined();
    expect(saved.externalSources).toEqual([sourceId]);
    expect(saved.snapshot.sheetOrder).toEqual([TABLE_SHEET_ID]);
    expect(saved.snapshot.sheets).toEqual({
      main: expect.objectContaining({
        cellData: {
          0: {
            0: {
              f: `=SUM(${sourceSheetName}!A1:A2)`,
              s: { cl: { rgb: "#f6f7f9" } },
            },
          },
        },
      }),
    });
  });

  test("gives an already-native external formula a white editor style", () => {
    const sourceId = "01a1282b-36b7-74f2-83fc-cedfbc75465b";
    const sourceSheetName = externalSourceSheetName(sourceId);
    const document = parseTableDocument({
      version: TABLE_DOCUMENT_VERSION,
      externalSources: [sourceId],
      snapshot: {
        sheets: {
          main: { cellData: { 0: { 1: { f: `=${sourceSheetName}!A1`, t: 1 } } } },
        },
        sheetOrder: ["main"],
      },
    });

    const hydrated = hydrateWorkbookSnapshot(document, options);
    const main = (hydrated.sheets as Record<string, Record<string, unknown>>).main;
    expect(main?.cellData).toEqual({
      0: {
        1: {
          f: `=${sourceSheetName}!A1`,
          t: 1,
          s: { cl: { rgb: "#f6f7f9" } },
        },
      },
    });
  });

  test("names a legacy reference after the table it points at", () => {
    const sourceId = "01a1282b-36b7-74f2-83fc-cedfbc75465b";
    const document = parseTableDocument({
      version: TABLE_DOCUMENT_VERSION,
      externalSources: [sourceId],
      externalFormulas: { "1:0": `=!${sourceId}:SUM(A1:A2)` },
      snapshot: {
        sheets: {
          main: { cellData: { 0: { 0: { f: `=${externalSourceSheetName(sourceId)}!A1` } } } },
        },
        sheetOrder: ["main"],
      },
    });
    const source = parseTableDocument({
      version: TABLE_DOCUMENT_VERSION,
      snapshot: { sheets: { main: { cellData: { 0: { 0: { v: 4 } } } } }, sheetOrder: ["main"] },
    });

    const hydrated = hydrateWorkbookSnapshot(
      document,
      { ...options, sheetName: "Totals" },
      [{ sheetName: "Fuel log", eventId: sourceId, document: source }],
      { [sourceId]: "Fuel log" },
    );
    const sheets = hydrated.sheets as Record<string, Record<string, unknown>>;
    expect(sheets.main?.name).toBe("Totals");
    expect(sheets.main?.cellData).toEqual({
      0: { 0: { f: "='Fuel log'!A1", s: { cl: { rgb: "#f6f7f9" } } } },
      1: { 0: { f: "=SUM('Fuel log'!A1:A2)", s: { cl: { rgb: "#f6f7f9" } } } },
    });
    expect(sheets[sourceSheetId(sourceId)]).toEqual(
      expect.objectContaining({ name: "Fuel log", hidden: 2, cellData: { 0: { 0: { v: 4 } } } }),
    );
  });

  test("parses a malformed document as an empty legacy table", () => {
    expect(parseTableDocument({ version: TABLE_DOCUMENT_VERSION, snapshot: null })).toEqual({
      rows: [],
    });
  });
});

describe("source sheet updates", () => {
  test("writes only changed cells and clears replaced or removed ones", () => {
    const previous = {
      0: { 0: { v: 1 }, 1: { f: "=A1*2", v: 2 } },
      1: { 0: { v: "kept", s: "style-a" } },
      2: { 0: { v: "removed" } },
    };
    const next = {
      0: { 0: { v: 1 }, 1: { v: 5 } },
      1: { 0: { v: "kept", s: "style-b" } },
      3: { 2: { v: "added" } },
    };

    expect(diffSourceCellData(previous, next)).toEqual({
      clear: { 0: { 1: null }, 2: { 0: null } },
      write: { 0: { 1: { v: 5 } }, 3: { 2: { v: "added" } } },
    });
  });

  test("is empty for an unchanged revision", () => {
    const cells = { 0: { 0: { v: 1 } } };
    expect(diffSourceCellData(cells, structuredClone(cells))).toEqual({ clear: {}, write: {} });
  });
});

describe("documentFromWorkbookSnapshot text color", () => {
  test("never stores dark text, and leaves the given snapshot untouched", () => {
    const snapshot = {
      sheetOrder: ["main"],
      styles: { dark: { cl: { rgb: "#000000" } } },
      sheets: {
        main: {
          id: "main",
          cellData: { 0: { 0: { v: "x", s: { cl: { rgb: "#222" } } }, 1: { v: "y", s: "dark" } } },
        },
      },
    };
    const before = structuredClone(snapshot);
    const document = documentFromWorkbookSnapshot(snapshot);
    expect(snapshot).toEqual(before);
    expect(JSON.stringify(document)).not.toMatch(/#000000|#222/);
  });
});

describe("workbook ids", () => {
  test("every mounted table gets its own runtime id", () => {
    const ids = new Set(Array.from({ length: 5 }, () => runtimeWorkbookId()));
    expect(ids.size).toBe(5);
    expect(ids.has(TABLE_WORKBOOK_ID)).toBe(false);
  });

  test("a document keeps the stored id whatever the running workbook was called", () => {
    const document = documentFromWorkbookSnapshot({
      ...emptyTableDocument().snapshot,
      id: runtimeWorkbookId(),
    });
    expect(document.snapshot.id).toBe(TABLE_WORKBOOK_ID);
  });
});

describe("withoutFormulaResults", () => {
  const document = (cellData: Record<string, unknown>): UniverTableDoc => ({
    version: TABLE_DOCUMENT_VERSION,
    snapshot: { sheetOrder: ["main"], sheets: { main: { id: "main", cellData } } },
  });

  test("ignores a recalculated formula value, not an edit", () => {
    const before = document({ 0: { 0: { v: 1 }, 1: { f: "=A1", t: 2, v: 1 } } });
    const recalculated = document({ 0: { 0: { v: 1 }, 1: { f: "=A1", t: 2, v: 2 } } });
    const edited = document({ 0: { 0: { v: 5 }, 1: { f: "=A1", t: 2, v: 1 } } });
    const newFormula = document({ 0: { 0: { v: 1 }, 1: { f: "=A1*2", t: 2, v: 1 } } });
    expect(withoutFormulaResults(recalculated)).toEqual(withoutFormulaResults(before));
    expect(withoutFormulaResults(edited)).not.toEqual(withoutFormulaResults(before));
    expect(withoutFormulaResults(newFormula)).not.toEqual(withoutFormulaResults(before));
  });

  test("covers shared formulas and leaves the given document untouched", () => {
    const shared = document({ 0: { 0: { si: "x", v: 3 } } });
    const copy = structuredClone(shared);
    expect(withoutFormulaResults(shared).snapshot).toEqual(
      document({ 0: { 0: { si: "x" } } }).snapshot,
    );
    expect(shared).toEqual(copy);
  });
});
