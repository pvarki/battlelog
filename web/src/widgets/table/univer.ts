import "@univerjs/preset-sheets-core/lib/index.css";
import "./univer.css";
import { IconInfoCircle } from "@tabler/icons-react";
import {
  IconManager,
  type ISetRangeValuesMutationParams,
  ISheetClipboardService,
  SetRangeValuesMutation,
  UniverSheetsCorePreset,
} from "@univerjs/preset-sheets-core";
import UniverPresetSheetsCoreEnUS from "@univerjs/preset-sheets-core/locales/en-US";
import {
  createUniver,
  darkBlueTheme,
  type DocumentDataModel,
  IUniverInstanceService,
  LocaleType,
  mergeLocales,
  UniverInstanceType,
} from "@univerjs/presets";
import { createElement } from "react";
import { language, t } from "../../i18n/index.ts";
import { colorUncoloredEditorText, REPLACE_TEXT_RUNS_COMMAND } from "./editor-text-color.ts";
import { univerFi } from "./locales/fi.ts";
import { overlayLocale } from "./locales/overlay.ts";
import { univerSv } from "./locales/sv.ts";
import { ensureReadableDocumentText, makeTextReadable, TABLE_TEXT_COLOR } from "./text-color.ts";
import { runtimeWorkbookId } from "./workbook.ts";

/**
 * Univer otherwise starts with a bright office-sheet palette. Keep its color
 * scale in the same order as its built-in dark theme, but use the BattleLog
 * design tokens so the canvas, controls, selection and status colors belong
 * to the dashboard rather than looking like an embedded third-party app.
 */
const TABLE_THEME = {
  ...darkBlueTheme,
  primary: {
    50: "#eaf3ff",
    100: "#d3e5ff",
    200: "#b0d0ff",
    300: "#9dc5ff",
    400: "#8abbff",
    500: "#6ea6f2",
    600: "#5590dd",
    700: "#437ac0",
    800: "#3364a2",
    900: "#244e84",
  },
  gray: {
    0: "#111418",
    50: "#1c2127",
    100: "#252a31",
    200: "#2f343c",
    300: "#383e47",
    400: "#6e7683",
    500: "#a0a8b3",
    600: "#c9cdd3",
    700: "#f6f7f9",
    800: "#f6f7f9",
    900: "#f6f7f9",
    1000: "#ffffff",
  },
  blue: {
    50: "#244e84",
    100: "#3364a2",
    200: "#437ac0",
    300: "#5590dd",
    400: "#6ea6f2",
    500: "#8abbff",
    600: "#9dc5ff",
    700: "#b0d0ff",
    800: "#d3e5ff",
    900: "#eaf3ff",
  },
  red: {
    50: "#7d2f32",
    100: "#a03c40",
    200: "#c44a4e",
    300: "#e35d61",
    400: "#ef7a7f",
    500: "#fa999c",
    600: "#faadb0",
    700: "#fac2c4",
    800: "#fbd8d9",
    900: "#fdecec",
  },
  orange: {
    50: "#71461a",
    100: "#945c22",
    200: "#b8722a",
    300: "#db8b32",
    400: "#eb9f49",
    500: "#fbb360",
    600: "#fcc482",
    700: "#fcd4a4",
    800: "#fde4c6",
    900: "#fef2e3",
  },
  yellow: {
    50: "#71461a",
    100: "#945c22",
    200: "#b8722a",
    300: "#db8b32",
    400: "#eb9f49",
    500: "#fbb360",
    600: "#fcc482",
    700: "#fcd4a4",
    800: "#fde4c6",
    900: "#fef2e3",
  },
  green: {
    50: "#1f4e35",
    100: "#2a6746",
    200: "#368359",
    300: "#43a377",
    400: "#5ab789",
    500: "#72ca9b",
    600: "#91d5b2",
    700: "#b0e1c8",
    800: "#ccecdc",
    900: "#e6f6ee",
  },
} as const;

const TABLE_DEFAULT_TEXT_COLOR = TABLE_TEXT_COLOR;
const SET_DOC_INPUT_STYLE_COMMAND = "doc.command.set-input-style";

/**
 * Commands whose payload can carry a text color into a cell or an editor.
 * Every cell write, including paste, undo, redo and the hidden source tables,
 * reaches the sheet as a `sheet.mutation.*`; every editor change as a
 * `doc.mutation.*`.
 */
const carriesTextColor = (id: string): boolean =>
  id.startsWith("sheet.mutation.") ||
  id.startsWith("doc.mutation.") ||
  id === REPLACE_TEXT_RUNS_COMMAND ||
  id === SET_DOC_INPUT_STYLE_COMMAND;

// The core preset does not include pictures or charts. These entries remove
// structural spreadsheet actions from the remaining contextual UI. Clipboard
// shortcuts and the context menu remain available.
const TABLE_MENU = {
  // Keep the basic font controls, but omit Excel's number-format ribbon,
  // layout/colour tools, large formula catalogue, and collaboration tools.
  // Formulas remain available by typing `=` into a cell or the formula bar.
  "sheet.operation.open.numfmt.panel": { hidden: true },
  "sheet.command.numfmt.set.percent": { hidden: true },
  "sheet.command.numfmt.set.currency": { hidden: true },
  "sheet.command.numfmt.add.decimal.command": { hidden: true },
  "sheet.command.numfmt.subtract.decimal.command": { hidden: true },
  "formula-ui.operation.insert-function.common": { hidden: true },
  "formula-ui.operation.insert-function.financial": { hidden: true },
  "formula-ui.operation.insert-function.logical": { hidden: true },
  "formula-ui.operation.insert-function.text": { hidden: true },
  "formula-ui.operation.insert-function.date": { hidden: true },
  "formula-ui.operation.insert-function.lookup": { hidden: true },
  "formula-ui.operation.insert-function.math": { hidden: true },
  "formula-ui.operation.insert-function.statistical": { hidden: true },
  "formula-ui.operation.insert-function.engineering": { hidden: true },
  "formula-ui.operation.insert-function.information": { hidden: true },
  "formula-ui.operation.insert-function.database": { hidden: true },
  "sheet.command.set-horizontal-text-align": { hidden: true },
  "sheet.command.set-vertical-text-align": { hidden: true },
  "sheet.command.set-text-wrap": { hidden: true },
  "sheet.command.set-shrink-to-fit": { hidden: true },
  "sheet.command.set-text-rotation": { hidden: true },
  "sheet.command.set-range-text-color": { hidden: true },
  "sheet.command.reset-range-text-color": { hidden: true },
  "sheet.command.reset-text-color": { hidden: true },
  "sheet.command.set-background-color": { hidden: true },
  "sheet.command.reset-background-color": { hidden: true },
  "sheet.command.set-border-basic": { hidden: true },
  "sheet.command.add-worksheet-merge": { hidden: true },
  "sheet.command.remove-worksheet-merge": { hidden: true },
  "sheet.command.toggle-gridlines": { hidden: true },
  "base-ui.operation.toggle-fullscreen": { hidden: true },
  "sheet.menu.paste": { hidden: true },
  // This parent appears in cell, row-header, and column-header context menus.
  // Range protection is not supported by dashboard tables.
  "sheet.contextMenu.permission": { hidden: true },
  // This occupies a separate top-right toolbar group.
  "sheet.command.add-range-protection-from-toolbar": { hidden: true },
  "base-ui.operation.toggle-shortcut-panel": { hidden: true },
  "ui.operation.open-feature-search": { hidden: true },
  "sheet.command.insert-row": { hidden: true },
  "sheet.command.insert-row-before": { hidden: true },
  "sheet.command.insert-row-after": { hidden: true },
  "sheet.command.insert-multi-rows-above": { hidden: true },
  "sheet.command.insert-multi-rows-after": { hidden: true },
  "sheet.command.insert-col": { hidden: true },
  "sheet.command.insert-col-before": { hidden: true },
  "sheet.command.insert-col-after": { hidden: true },
  "sheet.command.insert-multi-cols-before": { hidden: true },
  "sheet.command.insert-multi-cols-right": { hidden: true },
  "sheet.command.remove-row": { hidden: true },
  "sheet.command.remove-row-confirm": { hidden: true },
  "sheet.command.remove-col": { hidden: true },
  "sheet.command.remove-col-confirm": { hidden: true },
  "sheet.command.insert-sheet": { hidden: true },
  "sheet.command.remove-sheet": { hidden: true },
  "sheet.command.remove-sheet-confirm": { hidden: true },
  "sheet.command.copy-worksheet": { hidden: true },
  "sheet.command.set-worksheet-name": { hidden: true },
  "sheet.command.set-worksheet-hidden": { hidden: true },
} as const;

const TABLE_FONT_CANDIDATES = [
  "Inter",
  "Arial",
  "Calibri",
  "Cambria",
  "Courier New",
  "Georgia",
  "Helvetica",
  "Tahoma",
  "Times New Roman",
  "Trebuchet MS",
  "Verdana",
  "Noto Sans",
  "DejaVu Sans",
];

// Univer's default menu lists a large catalogue of operating-system fonts.
// Keep only fonts that this browser can actually render. Inter is bundled by
// BattleLog and remains the safe fallback while its webfont finishes loading.
const availableTableFonts = () => {
  const canvas = globalThis.document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) return [{ value: "Inter", label: "Inter" }];

  const sample = "abcdefghijklmnopqrstuvwxyz0123456789";
  const baseFonts = ["monospace", "serif", "sans-serif"];
  const baselineWidths = new Map(
    baseFonts.map((base) => {
      context.font = `72px ${base}`;
      return [base, context.measureText(sample).width];
    }),
  );
  const supported = TABLE_FONT_CANDIDATES.filter((font) =>
    baseFonts.some((base) => {
      context.font = `72px "${font}", ${base}`;
      return context.measureText(sample).width !== baselineWidths.get(base);
    }),
  );
  const fonts = supported.includes("Inter") ? supported : ["Inter", ...supported];
  return fonts.map((value) => ({ value, label: value }));
};

const REFERENCE_HELP_ICON = "battlelog-table-reference-help-icon";
const ReferenceHelpIcon = () => createElement(IconInfoCircle, { size: 16, stroke: 1.75 });

/**
 * Kept in its own dynamic module so the full spreadsheet editor is not part
 * of the normal dashboard payload or its service-worker app shell.
 */
export const createTableUniver = (
  container: HTMLElement,
  snapshot: unknown,
  hideControls = false,
  onShowReferenceHelp?: () => void,
) => {
  // Scope table-specific Univer adjustments so they cannot affect another
  // spreadsheet instance added elsewhere in the application.
  container.classList.add("table-univer");
  container.classList.toggle("table-univer--bare", hideControls);

  const { univer, univerAPI } = createUniver({
    locale: LocaleType.EN_US,
    theme: TABLE_THEME,
    locales: {
      // Univer has no Finnish or Swedish locale type: the UI language's
      // strings are laid over en-US, so untranslated ones stay in English.
      [LocaleType.EN_US]: overlayLocale(
        mergeLocales(UniverPresetSheetsCoreEnUS),
        language === "fi" ? univerFi : language === "sv" ? univerSv : {},
      ),
    },
    presets: [
      UniverSheetsCorePreset({
        container,
        header: !hideControls,
        toolbar: !hideControls,
        // A flat compact toolbar has the Excel-like controls without the
        // ribbon tabs and application menu.
        ribbonType: "simple",
        formulaBar: !hideControls,
        footer: false,
        contextMenu: true,
        disableAutoFocus: true,
        menu: TABLE_MENU,
        customFontFamily: { override: true, list: availableTableFonts() },
      }),
    ],
  });

  // The core preset installs its menu items while it boots. Apply the table
  // overrides once more after that registration so these items are removed
  // from the toolbar rather than merely inheriting a disabled state.
  univerAPI.updateMenuConfig(TABLE_MENU);

  // How to name another table in a formula. Its button is in the widget's
  // header (see View.tsx); the cell context menu has the same entry, where
  // the formula is being written.
  if (onShowReferenceHelp) {
    // Toolbar and menu icons resolve through the icon registry; a component
    // registered under the same name is not used for them.
    univer.__getInjector().get(IconManager).register(REFERENCE_HELP_ICON, ReferenceHelpIcon);
    univerAPI
      .createMenu({
        id: "battlelog.table.reference-help",
        icon: REFERENCE_HELP_ICON,
        title: t("formula.help"),
        tooltip: t("formula.helpTooltip"),
        action: onShowReferenceHelp,
        order: 10,
      })
      .appendTo(["contextMenu.mainArea", "contextMenu.others"]);
  }

  // A stored document or a source table may carry dark text from before this
  // guard existed. Fix a copy: parts of the snapshot are shared with cached
  // source documents.
  const readableSnapshot = structuredClone(snapshot) as Record<string, unknown>;
  makeTextReadable(readableSnapshot);
  // Every table stores the same workbook id; see `runtimeWorkbookId`.
  readableSnapshot.id = runtimeWorkbookId();
  const workbook = univerAPI.createWorkbook(
    readableSnapshot as Parameters<typeof univerAPI.createWorkbook>[0],
  );

  // A cross-table source arrives as a fresh, very-hidden sheet whenever this
  // workbook mounts. Its dependent cells may still carry a cached result in
  // the persisted snapshot, so tell Univer's own formula engine to perform a
  // full calculation after all runtime sheets exist. This preserves the
  // formula as the source of truth instead of writing a replacement value.
  univerAPI.getFormula().executeCalculation();

  // The formula bar is a separate Univer document. Give its input stream the
  // same text default as the sheet up front, instead of rewriting a cell after
  // the user has confirmed an edit.
  univerAPI.addEvent(univerAPI.Event.BeforeSheetEditStart, () => {
    void univerAPI.executeCommand(SET_DOC_INPUT_STYLE_COMMAND, {
      style: { cl: { rgb: TABLE_DEFAULT_TEXT_COLOR } },
    });
  });

  // The formula highlighter leaves the leading `=` uncolored, so the editor
  // drew it black on the dark canvas. Color it here, in our own code, rather
  // than in a dependency patch that silently stops applying.
  univerAPI.addEvent(univerAPI.Event.BeforeCommandExecute, ({ id, params }) => {
    if (id === REPLACE_TEXT_RUNS_COMMAND)
      colorUncoloredEditorText(params, TABLE_DEFAULT_TEXT_COLOR);
    // The one gate every text color passes before it reaches a cell or an
    // editor: whatever its source, a color that would not read on the dark
    // table becomes the table's text color.
    if (carriesTextColor(id)) makeTextReadable(params);
  });

  // Every editor of this table (the cell editor, the formula bar) is a Univer
  // document. Text in it without a color of its own, such as a formula the
  // highlighter cannot parse, falls back to the document default and then to
  // black. Hold that default at the table's text color whenever the renderer
  // reads the document, whichever way its content was last replaced.
  const instances = univer.__getInjector().get(IUniverInstanceService);
  const keepDocumentTextReadable = (document: DocumentDataModel) => {
    const readSnapshot = document.getSnapshot.bind(document);
    document.getSnapshot = () => {
      const snapshot = readSnapshot();
      ensureReadableDocumentText(snapshot);
      return snapshot;
    };
  };
  instances
    .getAllUnitsForType<DocumentDataModel>(UniverInstanceType.UNIVER_DOC)
    .forEach(keepDocumentTextReadable);
  instances
    .getTypeOfUnitAdded$<DocumentDataModel>(UniverInstanceType.UNIVER_DOC)
    .subscribe(({ unit }) => keepDocumentTextReadable(unit));

  // Univer registers this sheet-scoped service while the workbook is being
  // created. Registering the hook before that point made every table fail to
  // mount with a missing `sheet.clipboard-service` dependency.
  univer
    .__getInjector()
    .get(ISheetClipboardService)
    .addClipboardHook({
      id: "battlelog.table.clipboard-text-color",
      priority: -1_000,
      onPasteCells: (_pasteFrom, _pasteTo, cells) => {
        cells.forValue((_row, _column, cell) => makeTextReadable(cell));
        return { undos: [], redos: [] };
      },
    });

  return { univer, univerAPI, workbook };
};

type TableUniverAPI = ReturnType<typeof createTableUniver>["univerAPI"];

/**
 * Write a newer revision of a source table into its very-hidden runtime sheet.
 * A mutation, unlike a command, does not enter the undo stack, so Ctrl+Z
 * cannot roll back another table's data. The formula engine treats the
 * written ranges as dirty and recalculates only the dependent cells, which
 * is much cheaper than recreating the whole Univer instance.
 */
export const writeExternalSourceCells = (
  univerAPI: TableUniverAPI,
  unitId: string,
  sheetId: string,
  cellValue: ISetRangeValuesMutationParams["cellValue"],
): void => {
  univerAPI.syncExecuteCommand<ISetRangeValuesMutationParams>(SetRangeValuesMutation.id, {
    unitId,
    subUnitId: sheetId,
    cellValue,
  });
};
