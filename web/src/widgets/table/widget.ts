import { IconTable } from "@tabler/icons-react";
import { lazy } from "react";
import { z } from "zod";
import type { WidgetDescriptor, WidgetDocumentDescriptor } from "../../dashboard/registry.ts";
import { baseWidgetConfig } from "../../dashboard/widget-base.ts";
import {
  emptyTableDocument,
  type LegacyTableDoc,
  parseTableDocument,
  type TableDoc,
} from "./workbook.ts";

const columnSchema = z.object({
  id: z.string().min(1).max(64),
  label: z.string().min(1).max(40),
  /** "formula" columns compute over the row's number columns; not stored. */
  kind: z.enum(["text", "number", "formula"]).default("text"),
  formula: z.string().max(200).optional(),
});
export type TableColumn = z.infer<typeof columnSchema>;

/** Columns of a table saved before `columnCount` existed: it keeps the three it had. */
export const DEFAULT_COLUMN_COUNT = 3;
/** Columns a newly added table starts with. */
export const NEW_TABLE_COLUMN_COUNT = 10;
export const DEFAULT_ROW_COUNT = 10;

const columnLabel = (index: number): string => {
  let n = index;
  let label = "";
  do {
    label = String.fromCharCode("A".charCodeAt(0) + (n % 26)) + label;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return label;
};

export const tableColumns = (count = DEFAULT_COLUMN_COUNT): TableColumn[] =>
  Array.from({ length: count }, (_, index) => {
    const label = columnLabel(index);
    return {
      id: label,
      label,
      kind: "text",
      formula: undefined,
    };
  });

export const PRESET_TABLE_COLUMNS: TableColumn[] = tableColumns(NEW_TABLE_COLUMN_COUNT);

export const tableColumnCount = (count: number | undefined): number => {
  const parsed = Math.trunc(count ?? DEFAULT_COLUMN_COUNT);
  return Math.min(26, Math.max(1, parsed));
};

export const tableRowCount = (count: number | undefined): number => {
  const parsed = Math.trunc(count ?? DEFAULT_ROW_COUNT);
  return Math.min(500, Math.max(1, parsed));
};

const configSchema = z
  .object({
    ...baseWidgetConfig,
    columns: z.array(columnSchema).max(26).default([]),
    columnCount: z.number().int().min(1).max(26).default(DEFAULT_COLUMN_COUNT),
    rowCount: z.number().int().min(1).max(500).default(DEFAULT_ROW_COUNT),
    hideRowNumbers: z.boolean().default(false),
    hideColumnHeaders: z.boolean().default(false),
    /** Hides Univer's toolbar and formula bar, leaving the widget header and sheet. */
    hideWidgetHeader: z.boolean().default(false),
    /**
     * The name other tables' formulas use for this one (`=Stock!B3`). Falls
     * back to the title; see `references.ts`.
     */
    referenceName: z.string().max(64).optional(),
    /**
     * Turns cross-table references off for this table, both ways: its
     * formulas read no other table, and no other table can read it.
     */
    disableReferences: z.boolean().default(false),
    /** Row values live in the event log as a type:"table" event chain. */
    eventId: z.string().uuid().optional(),
  })
  .strict();

export type TableConfig = z.infer<typeof configSchema>;

const rowSchema = z.record(z.string());

/** Tolerant read: entries a raw API write could sneak in (null, arrays,
 * non-string cells) are dropped instead of crashing the render. */
export const parseRows = (data: unknown): LegacyTableDoc => {
  const rows = (data as { rows?: unknown } | null)?.rows;
  return {
    rows: Array.isArray(rows)
      ? rows.filter((r): r is Record<string, string> => rowSchema.safeParse(r).success)
      : [],
  };
};

export const widgetDocument: WidgetDocumentDescriptor<TableConfig, TableDoc> = {
  eventType: "table",
  empty: emptyTableDocument(),
  parse: parseTableDocument,
  headerFor: (config) => config.title?.trim() || "Table",
  // A table change normally settles shortly after the user leaves the cell.
  // Keep the UI responsive and coalesce rapid edits without making users wait
  // a full six seconds before the event is written.
  debounceMs: 2000,
};

export const descriptor: WidgetDescriptor<TableConfig, TableDoc> = {
  type: "table",
  Icon: IconTable,
  showOnMobile: false,
  name: "Table",
  description: "Spreadsheet with preset columns",
  group: "tools",
  help: {
    summary: "Spreadsheet-style table, shared through the event log.",
    uses: [
      "Type into cells like a spreadsheet",
      "Use number and formula columns for totals; the function button beside (i) lists the formulas",
      "Print the table",
    ],
    technical: [
      "Rows are stored as a table event; every save adds a version",
      "Formula cells are calculated in the browser and never stored",
      "Saves about six seconds after the last edit",
    ],
  },
  configSchema,
  defaultConfig: {
    columnCount: NEW_TABLE_COLUMN_COUNT,
    columns: PRESET_TABLE_COLUMNS,
    disableReferences: false,
    hideColumnHeaders: false,
    hideRowNumbers: false,
    hideWidgetHeader: false,
    rowCount: DEFAULT_ROW_COUNT,
  },
  defaultSize: { w: 18, h: 10 },
  minSize: { w: 6, h: 4 },
  needsSetup: false,
  document: widgetDocument,
  View: lazy(() => import("./View.tsx")),
  ConfigForm: lazy(() => import("./Config.tsx")),
};

export default descriptor;
