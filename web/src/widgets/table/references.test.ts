import { describe, expect, test } from "vitest";
import { formulaSheetName, formulaSheetNames } from "./external-reference.ts";
import {
  documentSheetNames,
  referenceDirectory,
  resolveSources,
  sanitizeTableReferenceName,
  tableReferenceName,
} from "./references.ts";
import { externalSourceSheetName, TABLE_DOCUMENT_VERSION, type TableDoc } from "./workbook.ts";

const STOCK = "01a1282b-36b7-74f2-83fc-cedfbc754601";
const FUEL = "01a1282b-36b7-74f2-83fc-cedfbc754602";
const DEPOT = "01a1282b-36b7-74f2-83fc-cedfbc754603";
const SELF = "01a1282b-36b7-74f2-83fc-cedfbc754604";

const table = (formulas: string[] = []): TableDoc => ({
  version: TABLE_DOCUMENT_VERSION,
  snapshot: {
    sheetOrder: ["main"],
    sheets: {
      main: { id: "main", cellData: { 0: Object.fromEntries(formulas.map((f, i) => [i, { f }])) } },
    },
  },
});

const widget = (id: string, config: Record<string, unknown>) => ({ id, type: "table", config });

describe("formula sheet names", () => {
  test("finds bare and quoted sheet names but not text in strings", () => {
    expect(formulaSheetNames(`=Stock!A1+SUM('Fuel log'!B2:B9)+LEN("Depot!A1")+'It''s'!C3`)).toEqual(
      ["Stock", "Fuel log", "It's"],
    );
  });

  test("quotes a name only when a formula needs it", () => {
    expect(formulaSheetName("Stock")).toBe("Stock");
    expect(formulaSheetName("Fuel log")).toBe("'Fuel log'");
    // Would otherwise read as a cell address.
    expect(formulaSheetName("AB12")).toBe("'AB12'");
  });

  test("reads the names used by a document's formulas", () => {
    expect(documentSheetNames(table(["=Stock!A1", "=SUM(Stock!A1:A3)+'Fuel log'!A1"]))).toEqual([
      "Stock",
      "Fuel log",
    ]);
  });
});

describe("table reference names", () => {
  test("default to a sanitized title", () => {
    expect(tableReferenceName({ title: "  Fuel [log]: north  " })).toBe("Fuel log north");
    expect(tableReferenceName({ title: "Ignored", referenceName: "Fuel" })).toBe("Fuel");
    expect(sanitizeTableReferenceName("x".repeat(40))).toHaveLength(31);
  });

  test("include tables inside tabs, and an ambiguous name resolves to neither", () => {
    const directory = referenceDirectory([
      widget("a", { title: "Stock", eventId: STOCK }),
      {
        id: "tabs",
        type: "tabs",
        config: { tabs: [widget("b", { title: "Fuel", eventId: FUEL })] },
      },
      widget("c", { title: "Dup", eventId: DEPOT }),
      widget("d", { referenceName: "dup" }),
      { id: "note", type: "note", config: { title: "Stock 2", eventId: SELF } },
    ]);
    expect(directory.byName.get("stock")).toMatchObject({ widgetId: "a", eventId: STOCK });
    expect(directory.byName.get("fuel")).toMatchObject({ widgetId: "b", eventId: FUEL });
    expect(directory.byName.get("dup")).toBe("ambiguous");
    expect(directory.byName.has("stock 2")).toBe(false);
  });

  test("leave out a table with references turned off", () => {
    const directory = referenceDirectory([
      widget("a", { title: "Stock", eventId: STOCK, disableReferences: true }),
      widget("b", { title: "Fuel", eventId: FUEL, disableReferences: false }),
    ]);
    expect(directory.byName.has("stock")).toBe(false);
    expect(directory.byEventId.has(STOCK)).toBe(false);
    expect(directory.byName.get("fuel")).toMatchObject({ widgetId: "b" });
  });
});

describe("source resolution", () => {
  const directory = referenceDirectory([
    widget("self", { title: "Totals", eventId: SELF }),
    widget("stock", { title: "Stock", eventId: STOCK }),
    widget("fuel", { title: "Fuel log", eventId: FUEL }),
    widget("depot", { title: "Depot", eventId: DEPOT }),
  ]);
  const self = { name: "Totals", eventId: SELF };

  test("follows references transitively as documents arrive", () => {
    const document = table(["=stock!A1"]);
    const first = resolveSources({ document, self, directory, documents: {} });
    expect(first.sources).toEqual([{ sheetName: "Stock", eventId: STOCK }]);
    expect(first.missing).toEqual([STOCK]);

    const second = resolveSources({
      document,
      self,
      directory,
      documents: { [STOCK]: table(["='Fuel log'!A1"]) },
    });
    expect(second.missing).toEqual([FUEL]);

    const done = resolveSources({
      document,
      self,
      directory,
      documents: {
        [STOCK]: table(["='Fuel log'!A1"]),
        // A cycle back to the first source and to this table itself.
        [FUEL]: table(["=Stock!A1+Totals!A1+Depot!A1"]),
        [DEPOT]: null,
      },
    });
    expect(done.sources.map((source) => source.sheetName)).toEqual(["Stock", "Fuel log", "Depot"]);
    expect(done.missing).toEqual([]);
  });

  test("ignores unknown names and this table's own name", () => {
    const resolution = resolveSources({
      document: table(["=Nowhere!A1+Totals!B2"]),
      self,
      directory,
      documents: {},
    });
    expect(resolution.sources).toEqual([]);
  });

  test("names a legacy event-id reference after its table when it is on the view", () => {
    const LOST = "01a1282b-36b7-74f2-83fc-cedfbc754699";
    const document: TableDoc = { ...table(), externalSources: [STOCK, LOST] } as TableDoc;
    const resolution = resolveSources({ document, self, directory, documents: {} });
    expect(resolution.legacyNames).toEqual({
      [STOCK]: "Stock",
      [LOST]: externalSourceSheetName(LOST),
    });
    expect(resolution.missing.sort()).toEqual([LOST, STOCK].sort());
  });
});
