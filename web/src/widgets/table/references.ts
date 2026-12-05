/**
 * Cross-table references by name.
 *
 * A table formula names another table on the same dashboard the way a
 * spreadsheet names another sheet: `=Stock!B3` or `=SUM('Fuel log'!C2:C20)`.
 * The document stores only that formula. The name is resolved at runtime,
 * through the dashboard's widget configs, to the other table's event; that
 * table is then loaded into this workbook as a very-hidden sheet with the same
 * name, which makes the formula an ordinary native Univer formula.
 *
 * Because nothing in the document names an event, a template fork or an
 * export/import (which give each widget a fresh event but keep its config)
 * keeps every reference pointing at the copy's own tables. A referenced table
 * may itself refer to others; those are loaded too, under the same names.
 *
 * No Univer imports: this runs before the editor chunk is loaded.
 */

import { formulaSheetNames } from "./external-reference.ts";
import {
  externalFormulasForDocument,
  externalSourceIdsForDocument,
  externalSourceSheetName,
  isUniverTableDoc,
  type TableDoc,
} from "./workbook.ts";

type JsonRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Characters a sheet name may not contain, plus the quote used to delimit one. */
const ILLEGAL_SHEET_NAME_CHARACTERS = /[[\]:*?/\\']/g;
/** Univer, like Excel, limits a sheet name to 31 characters. */
const MAX_SHEET_NAME_LENGTH = 31;

/** Sources loaded into one workbook, counting the transitive ones. */
export const MAX_REFERENCED_TABLES = 20;

/** A legal sheet name derived from user text, or "" when nothing is left. */
export const sanitizeTableReferenceName = (value: string | undefined): string =>
  (value ?? "")
    .replace(ILLEGAL_SHEET_NAME_CHARACTERS, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_SHEET_NAME_LENGTH)
    .trim();

/** The name other tables' formulas use; the table title unless one is set. */
export const tableReferenceName = (config: { referenceName?: string; title?: string }): string =>
  sanitizeTableReferenceName(config.referenceName || config.title);

/** Sheet names compare case-insensitively, as in other spreadsheets. */
const nameKey = (name: string): string => name.toLocaleLowerCase();

/** Every sheet name the first sheet of a table document refers to. */
export const documentSheetNames = (document: TableDoc): string[] => {
  if (!isUniverTableDoc(document)) return [];
  const snapshot = document.snapshot;
  const sheetOrder = Array.isArray(snapshot.sheetOrder) ? snapshot.sheetOrder : [];
  const sheets = isRecord(snapshot.sheets) ? snapshot.sheets : {};
  const sheet = sheets[typeof sheetOrder[0] === "string" ? sheetOrder[0] : ""];
  const cellData = isRecord(sheet) && isRecord(sheet.cellData) ? sheet.cellData : {};
  const names = new Set<string>();
  for (const cells of Object.values(cellData)) {
    if (!isRecord(cells)) continue;
    for (const cell of Object.values(cells)) {
      if (isRecord(cell) && typeof cell.f === "string") {
        for (const name of formulaSheetNames(cell.f)) names.add(name);
      }
    }
  }
  return [...names];
};

export type ReferenceTarget = {
  widgetId: string;
  /** The canonical spelling, used as the hidden sheet's name. */
  name: string;
  eventId?: string;
};

export type ReferenceDirectory = {
  /** By lower-cased name. Two tables with one name are ambiguous and resolve to neither. */
  byName: Map<string, ReferenceTarget | "ambiguous">;
  byEventId: Map<string, ReferenceTarget>;
};

type WidgetLike = { id: string; type: string; config?: unknown };

const childWidgets = (widget: WidgetLike): WidgetLike[] => {
  const tabs = isRecord(widget.config) ? widget.config.tabs : undefined;
  if (!Array.isArray(tabs)) return [];
  return tabs.filter(
    (tab): tab is WidgetLike =>
      isRecord(tab) && typeof tab.id === "string" && typeof tab.type === "string",
  );
};

const optionalString = (value: unknown): string | undefined =>
  typeof value === "string" ? value : undefined;

/** The referable tables of a dashboard, including tables inside tabs. */
export const referenceDirectory = (widgets: readonly WidgetLike[]): ReferenceDirectory => {
  const byName: ReferenceDirectory["byName"] = new Map();
  const byEventId: ReferenceDirectory["byEventId"] = new Map();
  for (const widget of widgets.flatMap((w) => [w, ...childWidgets(w)])) {
    if (widget.type !== "table" || !isRecord(widget.config)) continue;
    // A table with references turned off cannot be named by another table.
    if (widget.config.disableReferences === true) continue;
    const name = tableReferenceName({
      referenceName: optionalString(widget.config.referenceName),
      title: optionalString(widget.config.title),
    });
    const eventId = optionalString(widget.config.eventId)?.toLowerCase();
    const target: ReferenceTarget = { widgetId: widget.id, name, ...(eventId ? { eventId } : {}) };
    if (eventId) byEventId.set(eventId, target);
    if (!name) continue;
    const key = nameKey(name);
    byName.set(key, byName.has(key) ? "ambiguous" : target);
  }
  return { byName, byEventId };
};

/** A table loaded into this workbook as a hidden sheet. */
export type ResolvedSource = { sheetName: string; eventId: string };

export type SourceResolution = {
  sources: ResolvedSource[];
  /** Sources in the closure whose documents have not been loaded yet. */
  missing: string[];
  /**
   * The sheet name each legacy event-id reference now uses: the referenced
   * table's name when it is on this dashboard, otherwise the old hidden name.
   */
  legacyNames: Record<string, string>;
};

/**
 * Follows formula references from `document` through every table they reach.
 * `documents` holds the source documents loaded so far; a source whose
 * document is unknown is reported as missing and expanded once it arrives.
 */
export const resolveSources = ({
  document,
  self,
  directory,
  documents,
}: {
  document: TableDoc;
  self: { name: string; eventId?: string };
  directory: ReferenceDirectory;
  documents: Record<string, TableDoc | null | undefined>;
}): SourceResolution => {
  const sources = new Map<string, ResolvedSource>();
  const missing = new Set<string>();
  const legacyNames: Record<string, string> = {};
  const selfEventId = self.eventId?.toLowerCase();
  const reserved = new Set(self.name ? [nameKey(self.name)] : []);
  const queue: TableDoc[] = [document];

  const add = (sheetName: string, eventId: string) => {
    const key = nameKey(sheetName);
    if (eventId === selfEventId || reserved.has(key) || sources.has(key)) return;
    if (sources.size >= MAX_REFERENCED_TABLES) return;
    sources.set(key, { sheetName, eventId });
    const loaded = documents[eventId];
    if (loaded === undefined) missing.add(eventId);
    else if (loaded) queue.push(loaded);
  };

  for (let next = queue.shift(); next; next = queue.shift()) {
    // Event-id references written by earlier versions of this feature.
    const legacyIds = [
      ...externalSourceIdsForDocument(next),
      ...Object.values(externalFormulasForDocument(next)).flatMap((formula) => {
        const match = /^=!\s*([0-9a-f-]{36})/i.exec(formula);
        return match?.[1] ? [match[1].toLowerCase()] : [];
      }),
    ];
    for (const eventId of new Set(legacyIds)) {
      const sheetName =
        legacyNames[eventId] ??
        directory.byEventId.get(eventId)?.name ??
        externalSourceSheetName(eventId);
      legacyNames[eventId] = sheetName || externalSourceSheetName(eventId);
      add(legacyNames[eventId], eventId);
    }
    for (const name of documentSheetNames(next)) {
      const target = directory.byName.get(nameKey(name));
      if (target && target !== "ambiguous" && target.eventId) add(target.name, target.eventId);
    }
  }

  return { sources: [...sources.values()], missing: [...missing], legacyNames };
};
