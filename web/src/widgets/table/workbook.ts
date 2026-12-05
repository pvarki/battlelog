/**
 * Persistence boundary for the table widget.
 *
 * Univer's workbook snapshots contain quite a bit of presentation state. The
 * event log should keep cell data and intentional formatting, but not a sparse
 * table's empty rows, scroll position, extra sheets, or optional rich objects
 * such as drawings. This file deliberately has no Univer imports: it keeps the
 * document parser cheap for the eagerly-loaded widget registry and makes the
 * persistence contract easy to test.
 */

import {
  type ExternalFormulaMap,
  externalFormulaSourceIds,
  formulaSheetName,
  formulaSheetNames,
  normalizeExternalFormulas,
  parseExternalCellKey,
  parseExternalFormula,
} from "./external-reference.ts";
import { makeTextReadable, TABLE_TEXT_COLOR } from "./text-color.ts";

export const TABLE_DOCUMENT_VERSION = "battlelog-univer/v1";
export const TABLE_SHEET_ID = "main";
/** The workbook id stored in every table document. */
export const TABLE_WORKBOOK_ID = "battlelog-table";

let runtimeWorkbooks = 0;
/**
 * A workbook id unique to one mounted table. Univer's formula engine keeps
 * module-level caches keyed by workbook and sheet id, shared by every Univer
 * instance on the page. With the stored id, which is the same in every table,
 * a formula in one table read the cells of another.
 */
export const runtimeWorkbookId = (): string => `${TABLE_WORKBOOK_ID}-${++runtimeWorkbooks}`;
const TABLE_DEFAULT_TEXT_COLOR = TABLE_TEXT_COLOR;

type JsonRecord = Record<string, unknown>;

export type LegacyTableDoc = { rows: Record<string, string>[] };

export type UniverTableDoc = {
  version: typeof TABLE_DOCUMENT_VERSION;
  snapshot: JsonRecord;
  /**
   * Source event ids loaded as hidden Univer sheets at runtime. The visible
   * sheet uses normal native formulas to refer to those sheets.
   */
  externalSources?: string[];
  /** Legacy `=!event-id:...` formulas, migrated to native formulas on load. */
  externalFormulas?: ExternalFormulaMap;
};

/** A table can still read the compact row document written by older releases. */
export type TableDoc = LegacyTableDoc | UniverTableDoc;

export type TableSnapshotOptions = {
  title?: string;
  rowCount: number;
  columnCount: number;
  hideRowNumbers: boolean;
  hideColumnHeaders: boolean;
  columns: { id: string }[];
  /** The name other tables use for this one; it names the visible sheet. */
  sheetName?: string;
};

/** A referenced table, loaded into this workbook as a very-hidden sheet. */
export type SourceSheet = { sheetName: string; eventId: string; document: TableDoc };

/**
 * For each event-id reference written by an earlier version of this feature,
 * the sheet name it now uses (see `resolveSources` in `references.ts`).
 */
export type LegacySheetNames = Record<string, string>;

const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const indexedEntries = (value: unknown): [string, JsonRecord][] =>
  isRecord(value)
    ? Object.entries(value).filter(
        (entry): entry is [string, JsonRecord] => /^\d+$/.test(entry[0]) && isRecord(entry[1]),
      )
    : [];

const nonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.trim() !== "";

/**
 * A cell with an empty value has no semantic content. Formula, style, rich
 * text, validation metadata, and other non-null fields do have meaning and
 * must survive a snapshot round trip.
 */
const cellHasData = (cell: JsonRecord): boolean =>
  Object.entries(cell).some(([key, value]) => {
    if (key === "v") return value !== "" && value !== null && value !== undefined;
    if (key === "f") return nonEmptyString(value);
    if (key === "t") return false;
    return value !== null && value !== undefined;
  });

const compactCellData = (value: unknown): JsonRecord => {
  const rows: JsonRecord = {};
  for (const [rowIndex, cells] of indexedEntries(value)) {
    const compactedCells: JsonRecord = {};
    for (const [columnIndex, cell] of indexedEntries(cells)) {
      if (cellHasData(cell)) compactedCells[columnIndex] = clone(cell);
    }
    if (Object.keys(compactedCells).length) rows[rowIndex] = compactedCells;
  }
  return rows;
};

const compactIndexedData = (value: unknown): JsonRecord => {
  const data: JsonRecord = {};
  for (const [index, entry] of indexedEntries(value)) {
    if (Object.keys(entry).length) data[index] = clone(entry);
  }
  return data;
};

const nonEmptyArray = (value: unknown): unknown[] | undefined =>
  Array.isArray(value) && value.length ? clone(value) : undefined;

const pickRecord = (source: JsonRecord, keys: string[]): JsonRecord => {
  const picked: JsonRecord = {};
  for (const key of keys) {
    const value = source[key];
    if (value !== undefined && value !== null) picked[key] = clone(value);
  }
  return picked;
};

const validStyles = (value: unknown): JsonRecord => (isRecord(value) ? clone(value) : {});

const firstSheetId = (snapshot: JsonRecord): string => {
  const sheetOrder = snapshot.sheetOrder;
  if (Array.isArray(sheetOrder) && typeof sheetOrder[0] === "string" && sheetOrder[0]) {
    return sheetOrder[0];
  }
  if (isRecord(snapshot.sheets)) {
    const [first] = Object.keys(snapshot.sheets);
    if (first) return first;
  }
  return TABLE_SHEET_ID;
};

/**
 * Strip snapshot state that a BattleLog table intentionally does not support.
 * In particular, this makes a one-sheet invariant durable rather than merely
 * hiding Univer's sheet tabs in the UI.
 */
export const compactWorkbookSnapshot = (value: unknown): JsonRecord => {
  const source = isRecord(value) ? value : {};
  const sheetId = firstSheetId(source);
  const sheets = isRecord(source.sheets) ? source.sheets : {};
  const rawSheet = isRecord(sheets[sheetId]) ? sheets[sheetId] : {};

  const sheet = pickRecord(rawSheet, [
    "id",
    "name",
    "defaultStyle",
    "defaultColumnWidth",
    "defaultRowHeight",
    "freeze",
    "showGridlines",
    "gridlinesColor",
    "rightToLeft",
  ]);
  sheet.id = sheetId;
  sheet.cellData = compactCellData(rawSheet.cellData);

  const rowData = compactIndexedData(rawSheet.rowData);
  if (Object.keys(rowData).length) sheet.rowData = rowData;
  const columnData = compactIndexedData(rawSheet.columnData);
  if (Object.keys(columnData).length) sheet.columnData = columnData;
  const mergeData = nonEmptyArray(rawSheet.mergeData);
  if (mergeData) sheet.mergeData = mergeData;

  const workbook = pickRecord(source, [
    "id",
    "name",
    "appVersion",
    "locale",
    "dateSystem",
    "defaultStyle",
  ]);
  workbook.id = typeof workbook.id === "string" && workbook.id ? workbook.id : TABLE_WORKBOOK_ID;
  workbook.name = typeof workbook.name === "string" && workbook.name ? workbook.name : "Table";
  workbook.appVersion =
    typeof workbook.appVersion === "string" && workbook.appVersion ? workbook.appVersion : "1.0.4";
  workbook.locale =
    typeof workbook.locale === "string" && workbook.locale ? workbook.locale : "en-US";
  workbook.styles = validStyles(source.styles);
  workbook.sheetOrder = [sheetId];
  workbook.sheets = { [sheetId]: sheet };
  return workbook;
};

const parseLegacyRows = (data: unknown): LegacyTableDoc => {
  const rows = isRecord(data) ? data.rows : undefined;
  return {
    rows: Array.isArray(rows)
      ? rows.filter(
          (row): row is Record<string, string> =>
            isRecord(row) && Object.values(row).every((cell) => typeof cell === "string"),
        )
      : [],
  };
};

export const isUniverTableDoc = (value: TableDoc): value is UniverTableDoc =>
  "version" in value && value.version === TABLE_DOCUMENT_VERSION;

/** Normalized external-reference metadata, empty for legacy documents. */
export const externalFormulasForDocument = (document: TableDoc): ExternalFormulaMap =>
  isUniverTableDoc(document) ? normalizeExternalFormulas(document.externalFormulas) : {};

/** Sources for native cross-sheet formulas, including documents awaiting migration. */
export const externalSourceIdsForDocument = (document: TableDoc): string[] => {
  if (!isUniverTableDoc(document)) return [];
  const explicit = Array.isArray(document.externalSources)
    ? document.externalSources.filter(nonEmptyString)
    : [];
  return [
    ...new Set([
      ...explicit.map((value) => value.toLowerCase()),
      ...externalFormulaSourceIds(externalFormulasForDocument(document)),
    ]),
  ].sort();
};

// Sheet names must stay short enough for Excel-compatible spreadsheet engines.
// Twenty-four UUID hex characters make collisions impractical while preserving
// Univer's 31-character Excel-compatible sheet-name limit.
export const externalSourceSheetName = (eventId: string): string =>
  `source_${eventId.replaceAll("-", "").slice(0, 24)}`;

const legacySheetName = (eventId: string, names: LegacySheetNames): string =>
  names[eventId] || externalSourceSheetName(eventId);

const nativeFormulaForExternalFormula = (
  formula: string,
  names: LegacySheetNames,
): string | null => {
  const parsed = parseExternalFormula(formula);
  if (!parsed) return null;
  const sourceSheet = formulaSheetName(legacySheetName(parsed.eventId, names));
  // Prefix each A1 reference or range with the source sheet. The original
  // expression supports simple scalar references and aggregates.
  const expression = parsed.expression.replace(
    /\$?[A-Z]+\$?[1-9]\d*(?::\$?[A-Z]+\$?[1-9]\d*)?/gi,
    (reference) => `${sourceSheet}!${reference}`,
  );
  return `=${expression}`;
};

/** Point `source_<hash>!` references of the previous version at their current sheet name. */
const renameLegacySheets = (formula: string, names: LegacySheetNames): string => {
  let renamed = formula;
  for (const [eventId, name] of Object.entries(names)) {
    const legacy = externalSourceSheetName(eventId);
    if (name === legacy) continue;
    // `legacy` is only [a-z0-9_], so it needs no escaping.
    renamed = renamed.replace(
      new RegExp(`(?<![\\p{L}\\p{N}_.'])${legacy}!`, "giu"),
      `${formulaSheetName(name)}!`,
    );
  }
  return renamed;
};

/** Read current snapshots defensively, otherwise preserve the old table payload. */
export const parseTableDocument = (data: unknown): TableDoc => {
  if (isRecord(data) && data.version === TABLE_DOCUMENT_VERSION && isRecord(data.snapshot)) {
    const externalFormulas = normalizeExternalFormulas(data.externalFormulas);
    const externalSources = Array.isArray(data.externalSources)
      ? data.externalSources.filter(nonEmptyString).map((value) => value.toLowerCase())
      : [];
    return {
      version: TABLE_DOCUMENT_VERSION,
      snapshot: compactWorkbookSnapshot(data.snapshot),
      ...(externalSources.length ? { externalSources: [...new Set(externalSources)].sort() } : {}),
      ...(Object.keys(externalFormulas).length ? { externalFormulas } : {}),
    };
  }
  return parseLegacyRows(data);
};

export const emptyTableDocument = (): UniverTableDoc => ({
  version: TABLE_DOCUMENT_VERSION,
  snapshot: compactWorkbookSnapshot({}),
});

const cellAt = (cellData: JsonRecord, row: number, column: number): JsonRecord | undefined => {
  const cells = cellData[String(row)];
  const cell = isRecord(cells) ? cells[String(column)] : undefined;
  return isRecord(cell) ? cell : undefined;
};

const setCell = (cellData: JsonRecord, row: number, column: number, cell: JsonRecord): void => {
  const rowKey = String(row);
  const cells = isRecord(cellData[rowKey]) ? cellData[rowKey] : {};
  cells[String(column)] = cell;
  cellData[rowKey] = cells;
};

/**
 * Formula editors create a short-lived document from the cell's own style.
 * The sheet default already makes the canvas white, but an unstyled formula
 * can otherwise reopen with Univer's office-black editor default. Only fill
 * in a missing colour so deliberate cell formatting always wins.
 */
const withDefaultTextColor = (cell: JsonRecord): JsonRecord => {
  const styled = clone(cell);
  if (isRecord(styled.s)) {
    if ("cl" in styled.s) return styled;
    styled.s = { ...styled.s, cl: { rgb: TABLE_DEFAULT_TEXT_COLOR } };
    return styled;
  }
  if (styled.s === undefined || styled.s === null) {
    styled.s = { cl: { rgb: TABLE_DEFAULT_TEXT_COLOR } };
  }
  return styled;
};

const referencesAnotherSheet = (formula: unknown): boolean =>
  typeof formula === "string" && formulaSheetNames(formula).length > 0;

const legacySnapshot = (rows: Record<string, string>[], columns: { id: string }[]): JsonRecord => {
  const cellData: JsonRecord = {};
  rows.forEach((row, rowIndex) => {
    const cells: JsonRecord = {};
    columns.forEach((column, columnIndex) => {
      const value = row[column.id];
      if (!nonEmptyString(value)) return;
      cells[String(columnIndex)] = value.startsWith("=") ? { f: value } : { v: value };
    });
    if (Object.keys(cells).length) cellData[String(rowIndex)] = cells;
  });
  return compactWorkbookSnapshot({
    sheets: { [TABLE_SHEET_ID]: { id: TABLE_SHEET_ID, cellData } },
    sheetOrder: [TABLE_SHEET_ID],
  });
};

const sourceWorkbookSnapshot = (document: TableDoc, columns: { id: string }[]): JsonRecord =>
  compactWorkbookSnapshot(
    isUniverTableDoc(document) ? document.snapshot : legacySnapshot(document.rows, columns),
  );

/**
 * The first sheet's cell data, with references from earlier versions of this
 * feature migrated: `=!event-id:…` formulas become native formulas, and the
 * old hash-named hidden sheets take the referenced table's name.
 */
const migratedCellData = (
  document: TableDoc,
  columns: { id: string }[],
  names: LegacySheetNames,
): JsonRecord => {
  const snapshot = sourceWorkbookSnapshot(document, columns);
  const sheet = (snapshot.sheets as JsonRecord)[firstSheetId(snapshot)];
  const cellData = isRecord(sheet) && isRecord(sheet.cellData) ? sheet.cellData : {};
  for (const [key, formula] of Object.entries(externalFormulasForDocument(document))) {
    const coordinate = parseExternalCellKey(key);
    const nativeFormula = nativeFormulaForExternalFormula(formula, names);
    if (!coordinate || !nativeFormula) continue;
    const converted = clone(cellAt(cellData, coordinate.row, coordinate.column) ?? {});
    converted.f = nativeFormula;
    delete converted.v;
    setCell(cellData, coordinate.row, coordinate.column, converted);
  }
  if (Object.keys(names).length) {
    for (const [, cells] of indexedEntries(cellData)) {
      for (const [, cell] of indexedEntries(cells)) {
        if (typeof cell.f === "string") cell.f = renameLegacySheets(cell.f, names);
      }
    }
  }
  return cellData;
};

/** The hidden sheet's id. Its name is the one formulas use. */
export const sourceSheetId = (eventId: string): string => `source:${eventId}`;

/** Cell data for a source table's hidden runtime sheet. */
export const externalSourceCellData = (
  document: TableDoc,
  columns: { id: string }[],
  names: LegacySheetNames = {},
): JsonRecord => migratedCellData(document, columns, names);

/** A sparse `row -> column -> cell` matrix; `null` deletes a cell. */
export type CellMatrix = Record<string, Record<string, JsonRecord | null>>;

/**
 * The cell writes that turn one hidden source sheet into a newer revision.
 * Univer merges written cells into existing ones, so a changed cell is first
 * cleared: otherwise a formula or rich text left on it would survive. Style
 * ids belong to the source workbook and are irrelevant to formula values.
 */
export const diffSourceCellData = (
  previous: JsonRecord,
  next: JsonRecord,
): { clear: CellMatrix; write: CellMatrix } => {
  const clear: CellMatrix = {};
  const write: CellMatrix = {};
  const put = (matrix: CellMatrix, row: string, column: string, cell: JsonRecord | null) => {
    matrix[row] = { ...matrix[row], [column]: cell };
  };
  const withoutStyle = (cell: JsonRecord | undefined): JsonRecord | undefined =>
    cell ? Object.fromEntries(Object.entries(cell).filter(([key]) => key !== "s")) : undefined;
  const rows = new Set([...Object.keys(previous), ...Object.keys(next)]);
  for (const row of rows) {
    const before = isRecord(previous[row]) ? previous[row] : {};
    const after = isRecord(next[row]) ? next[row] : {};
    for (const column of new Set([...Object.keys(before), ...Object.keys(after)])) {
      const oldCell = withoutStyle(isRecord(before[column]) ? before[column] : undefined);
      const newCell = withoutStyle(isRecord(after[column]) ? after[column] : undefined);
      if (JSON.stringify(oldCell) === JSON.stringify(newCell)) continue;
      if (oldCell) put(clear, row, column, null);
      if (newCell) put(write, row, column, newCell);
    }
  }
  return { clear, write };
};

/**
 * Univer's formula engine operates within one workbook. A referenced table
 * is therefore represented by an ordinary, very-hidden worksheet while this
 * widget is mounted. Only the visible sheet is persisted, so the source data
 * remains owned by its own event document.
 */
const withExternalSourceSheets = (
  workbook: JsonRecord,
  sources: SourceSheet[],
  columns: { id: string }[],
  names: LegacySheetNames,
): JsonRecord => {
  const mainSheetId = firstSheetId(workbook);
  const sheets = workbook.sheets as JsonRecord;
  const nextSheets: JsonRecord = { [mainSheetId]: sheets[mainSheetId] };
  const sheetOrder = [mainSheetId];

  for (const { sheetName, eventId, document } of sources) {
    const sourceSnapshot = sourceWorkbookSnapshot(document, columns);
    const sourceSheets = sourceSnapshot.sheets as JsonRecord;
    const sourceSheet = clone(sourceSheets[firstSheetId(sourceSnapshot)]) as JsonRecord;
    const sheetId = sourceSheetId(eventId);

    sourceSheet.id = sheetId;
    sourceSheet.name = sheetName;
    sourceSheet.cellData = migratedCellData(document, columns, names);
    sourceSheet.hidden = 2; // WorksheetHiddenState.VERY_HIDDEN
    // Runtime-only source docs deliberately have no widget config. Their
    // maximum legal dimensions cover all table settings and formula ranges.
    sourceSheet.rowCount = 500;
    sourceSheet.columnCount = 26;
    nextSheets[sheetId] = sourceSheet;
    sheetOrder.push(sheetId);
  }

  return { ...workbook, sheetOrder, sheets: nextSheets };
};

/**
 * Adds display-only settings from the widget config immediately before a
 * snapshot is loaded. Row/column count is intentionally not persisted in the
 * event document; settings remain the one source of truth for it.
 */
export const hydrateWorkbookSnapshot = (
  document: TableDoc,
  options: TableSnapshotOptions,
  sources: SourceSheet[] = [],
  legacyNames: LegacySheetNames = {},
): JsonRecord => {
  const compacted = compactWorkbookSnapshot(
    isUniverTableDoc(document) ? document.snapshot : legacySnapshot(document.rows, options.columns),
  );
  const sheetId = firstSheetId(compacted);
  const sheets = compacted.sheets as JsonRecord;
  const sheet = clone(sheets[sheetId]) as JsonRecord;
  const title = options.title?.trim() || "Table";

  sheet.id = sheetId;
  // The visible sheet carries this table's reference name, so a formula that
  // names its own table means the same here as in tables that load it.
  sheet.name = options.sheetName || title;
  sheet.rowCount = options.rowCount;
  sheet.columnCount = options.columnCount;
  sheet.rowHeader = { width: 46, hidden: options.hideRowNumbers ? 1 : 0 };
  sheet.columnHeader = { height: 24, hidden: options.hideColumnHeaders ? 1 : 0 };
  // Univer otherwise gives a newly entered value its office-sheet black text
  // color. A sheet default affects future cells without replacing an explicit
  // color that an existing cell already carries.
  sheet.defaultStyle = {
    ...(isRecord(sheet.defaultStyle) ? sheet.defaultStyle : {}),
    cl: { rgb: TABLE_DEFAULT_TEXT_COLOR },
  };

  // A cross-table formula cell gets an explicit white text style, because the
  // formula editor otherwise reopens it with Univer's black default. This
  // affects the runtime snapshot; the event payload receives it on next save.
  const cellData = migratedCellData(document, options.columns, legacyNames);
  for (const [rowText, cells] of indexedEntries(cellData)) {
    for (const [columnText, cell] of indexedEntries(cells)) {
      if (!referencesAnotherSheet(cell.f)) continue;
      setCell(cellData, Number(rowText), Number(columnText), withDefaultTextColor(cell));
    }
  }
  sheet.cellData = cellData;

  const visibleWorkbook = {
    ...compacted,
    name: title,
    sheetOrder: [sheetId],
    sheets: { [sheetId]: sheet },
  };
  return withExternalSourceSheets(visibleWorkbook, sources, options.columns, legacyNames);
};

/**
 * Turn Univer's save result into the compact event payload. No dark text is
 * ever stored: the copy is fixed, never Univer's own model.
 */
export const documentFromWorkbookSnapshot = (
  snapshot: unknown,
  externalSources: string[] = [],
): UniverTableDoc => {
  const compacted = structuredClone(compactWorkbookSnapshot(snapshot));
  // The running workbook has a per-mount id (`runtimeWorkbookId`); the
  // document keeps the stored one, so a remount alone changes nothing.
  compacted.id = TABLE_WORKBOOK_ID;
  makeTextReadable(compacted);
  return {
    version: TABLE_DOCUMENT_VERSION,
    snapshot: compacted,
    ...(externalSources.length ? { externalSources: [...new Set(externalSources)].sort() } : {}),
  };
};

/**
 * The document without the values its formulas computed: what a save has to
 * keep. Univer calculates asynchronously and recalculates whenever a source
 * table changes, so comparing whole documents saved a new version on every
 * open and every source update, with no edit in this table. Each of those
 * saves reached the tables reading this one, which then recalculated and
 * saved in turn.
 */
export const withoutFormulaResults = (document: UniverTableDoc): UniverTableDoc => {
  const copy = structuredClone(document);
  const sheets = isRecord(copy.snapshot.sheets) ? copy.snapshot.sheets : {};
  for (const sheet of Object.values(sheets)) {
    if (!isRecord(sheet)) continue;
    for (const [, cells] of indexedEntries(sheet.cellData)) {
      for (const [, cell] of indexedEntries(cells)) {
        if (nonEmptyString(cell.f) || nonEmptyString(cell.si)) {
          delete cell.v;
          delete cell.t;
        }
      }
    }
  }
  return copy;
};
