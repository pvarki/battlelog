import { ActionIcon, Box, Text, Tooltip } from "@mantine/core";
import { IconMathFunction } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import type { WidgetViewProps } from "../../dashboard/registry.ts";
import { DOC_STATUS_LABEL, useWidgetDocument } from "../../dashboard/useEventDocument.ts";
import { WidgetHeaderAction } from "../../dashboard/WidgetHeaderSlot.tsx";
import { ReferenceHelp } from "./ReferenceHelp.tsx";
import { tableReferenceName } from "./references.ts";
import { type ExternalTableSources, useExternalTableSources } from "./useExternalTableSources.ts";
import {
  tableColumnCount,
  tableColumns,
  type TableConfig,
  tableRowCount,
  widgetDocument,
} from "./widget.ts";
import {
  diffSourceCellData,
  documentFromWorkbookSnapshot,
  externalSourceCellData,
  externalSourceIdsForDocument,
  externalSourceSheetName,
  hydrateWorkbookSnapshot,
  type SourceSheet,
  sourceSheetId,
  type TableDoc,
  withoutFormulaResults,
} from "./workbook.ts";

// Start downloading the spreadsheet engine with this view, in parallel with
// the event document and any source tables, rather than after they arrive.
const univerModule = import("./univer.ts");

type SpreadsheetProps = {
  document: TableDoc;
  config: TableConfig;
  /** This table's reference name, which names its visible sheet. */
  sheetName: string;
  externalSources: Pick<ExternalTableSources, "sources" | "legacyNames">;
  /** `final` is only used while unmounting, when the debounce can no longer run. */
  onDocumentChange: (document: TableDoc, final?: boolean) => void;
  onShowReferenceHelp: () => void;
};

// Univer and JSON transport may enumerate otherwise identical object keys in
// different orders. A canonical signature keeps our own SSE echo from looking
// like a remote workbook revision (which would recreate the whole editor).
const documentSignature = (document: unknown): string => {
  const stringify = (value: unknown): string => {
    if (Array.isArray(value)) return `[${value.map(stringify).join(",")}]`;
    if (value && typeof value === "object") {
      const record = value as Record<string, unknown>;
      return `{${Object.keys(record)
        .sort()
        .map((key) => `${JSON.stringify(key)}:${stringify(record[key])}`)
        .join(",")}}`;
    }
    return JSON.stringify(value);
  };
  return stringify(document);
};

/**
 * The interactive Univer instance deliberately lives behind the table widget's
 * lazy boundary. A new instance is made only when the event document comes
 * from another editor or a display setting changes; local edits retain the
 * native selection and undo stack.
 */
const Spreadsheet = ({
  document,
  config,
  sheetName,
  externalSources,
  onDocumentChange,
  onShowReferenceHelp,
}: SpreadsheetProps) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const changeRef = useRef(onDocumentChange);
  changeRef.current = onDocumentChange;
  const referenceHelpRef = useRef(onShowReferenceHelp);
  referenceHelpRef.current = onShowReferenceHelp;
  // The component key below owns when a document/source update recreates the
  // sheet. Keep this instance's persistence context fixed so ordinary local
  // saves do not reset the cursor or undo stack.
  const initialDocument = useRef(document).current;
  const initialExternalSources = useRef(externalSources).current;
  // Later source revisions are written into the running workbook in place.
  const latestSources = useRef(externalSources.sources);
  latestSources.current = externalSources.sources;
  const applySources = useRef<((sources: SourceSheet[]) => void) | undefined>(undefined);

  // This component is keyed by display settings and remote revisions below.
  // Keeping the initial snapshot in a ref means a local event-log update does
  // not tear down the editor that just produced it.
  const initialSnapshot = useRef<ReturnType<typeof hydrateWorkbookSnapshot> | null>(null);
  const columnCount = tableColumnCount(config.columnCount);
  const legacyColumns = useRef([
    ...config.columns.slice(0, columnCount),
    ...tableColumns(columnCount).slice(config.columns.length),
  ]).current;
  if (!initialSnapshot.current) {
    initialSnapshot.current = hydrateWorkbookSnapshot(
      initialDocument,
      {
        title: config.title,
        sheetName,
        rowCount: tableRowCount(config.rowCount),
        columnCount,
        hideRowNumbers: config.hideRowNumbers,
        hideColumnHeaders: config.hideColumnHeaders,
        columns: legacyColumns,
      },
      initialExternalSources.sources,
      initialExternalSources.legacyNames,
    );
  }

  // The screen has one sheet, no sheet bar, and no import/export or chart
  // plugins. `documentFromWorkbookSnapshot` also enforces this on every save.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const snapshot = initialSnapshot.current;
    if (!snapshot) return;

    let disposed = false;
    const container = globalThis.document.createElement("div");
    container.style.height = "100%";
    container.style.minHeight = "0";
    host.append(container);

    let disposeUniver: (() => void) | undefined;
    void univerModule.then(({ createTableUniver, writeExternalSourceCells }) => {
      if (disposed) return;
      const { univer, univerAPI, workbook } = createTableUniver(
        container,
        snapshot,
        config.hideWidgetHeader,
        () => referenceHelpRef.current(),
      );
      if (disposed) {
        univer.dispose();
        container.remove();
        return;
      }

      let ready = false;
      let saveFrame: number | undefined;
      let formulaBarTimer: ReturnType<typeof setTimeout> | undefined;
      let formulaBarArmed = false;
      let cellEditActive = false;
      // Cross-table formulas are normal Univer formulas whose source sheets
      // were included in this runtime workbook as very-hidden worksheets.
      // Event-id references from an earlier version of this feature keep
      // their old hidden sheet, and so their saved event ids, until the
      // referenced table is on this dashboard and can be named instead.
      const { legacyNames } = initialExternalSources;
      const unnamedLegacySources = externalSourceIdsForDocument(initialDocument).filter(
        (eventId) => (legacyNames[eventId] ?? "") === externalSourceSheetName(eventId),
      );
      const currentDocument = () =>
        documentFromWorkbookSnapshot(workbook.save(), unnamedLegacySources);
      // Source sheets that exist in this workbook, with the cells last written
      // to them. Adding or removing a source sheet remounts the table instead.
      const sourceCells = new Map<string, ReturnType<typeof externalSourceCellData>>();
      for (const { eventId, document: source } of initialExternalSources.sources) {
        sourceCells.set(eventId, externalSourceCellData(source, legacyColumns, legacyNames));
      }
      applySources.current = (sources) => {
        if (disposed) return;
        for (const { eventId, document: source } of sources) {
          const previous = sourceCells.get(eventId);
          if (!previous) continue;
          const next = externalSourceCellData(source, legacyColumns, legacyNames);
          const { clear, write } = diffSourceCellData(previous, next);
          sourceCells.set(eventId, next);
          const sheetId = sourceSheetId(eventId);
          if (Object.keys(clear).length) {
            writeExternalSourceCells(univerAPI, workbook.getId(), sheetId, clear);
          }
          if (Object.keys(write).length) {
            writeExternalSourceCells(univerAPI, workbook.getId(), sheetId, write);
          }
        }
      };
      // A source may have changed while the engine was still loading.
      applySources.current(latestSources.current);
      // Only an edit is saved: a recalculated formula value alone is not,
      // whether it comes from the first calculation or a source update.
      const editSignature = (document: ReturnType<typeof currentDocument>) =>
        documentSignature(withoutFormulaResults(document));
      let lastSaved = editSignature(currentDocument());
      const readyFrame = requestAnimationFrame(() => {
        // Formula and layout plugins can issue setup commands just after mount.
        // They must not create an empty event before the user changes a cell.
        lastSaved = editSignature(currentDocument());
        ready = true;
      });
      const persistWorkbook = (force = false) => {
        saveFrame = undefined;
        if ((disposed && !force) || !ready) return;
        const next = currentDocument();
        const nextSignature = editSignature(next);
        if (nextSignature === lastSaved) return;
        lastSaved = nextSignature;
        // Normal edits use the document hook's short debounce. The one
        // exception is unmounting: no future timer is guaranteed to run.
        changeRef.current(next, force);
      };
      const queuePersistence = () => {
        // Sheet commands are reported while Univer is applying them. Taking
        // the snapshot in the next frame avoids reading the pre-edit cell
        // state (which made a just-edited cell look empty after a reload).
        if (disposed || saveFrame !== undefined) return;
        saveFrame = requestAnimationFrame(() => persistWorkbook());
      };
      const commitFormulaBar = () => {
        formulaBarTimer = undefined;
        formulaBarArmed = false;
        // The formula bar holds an edit in Univer's editor buffer until Enter
        // or the tick button is used. That means `workbook.save()` still sees
        // the old cell even though the user has finished typing. Commit an
        // idle formula-bar edit first; its normal value-change event then
        // follows the same debounced persistence path as an in-cell edit.
        void univerAPI
          .executeCommand("sheet.operation.set-cell-edit-visible", {
            visible: false,
            unitId: workbook.getId(),
          })
          .then(queuePersistence);
      };
      const onFormulaBarInput = () => {
        // Univer portals the editable formula field outside the workbook DOM
        // tree. A document-level listener is therefore required. The flag is
        // armed only by this workbook's visual formula bar, so a second table
        // on the same dashboard cannot react to this editor's keystrokes.
        if (!formulaBarArmed || !globalThis.document.activeElement?.id.endsWith("FORMULA_BAR")) {
          return;
        }
        clearTimeout(formulaBarTimer);
        formulaBarTimer = setTimeout(commitFormulaBar, 2000);
      };
      const trackFormulaBarFocus = (event: PointerEvent) => {
        if (!(event.target instanceof Element)) return;
        formulaBarArmed = Boolean(event.target.closest('[data-u-comp="formula-bar"]'));
      };
      const startAppendingToCell = (event: KeyboardEvent) => {
        // A click only selects. The first printable key enters edit mode at
        // the end of the selected cell, matching the direct-entry flow needed
        // by the dashboard rather than replacing a cell on the first key.
        if (
          cellEditActive ||
          event.defaultPrevented ||
          event.isComposing ||
          event.ctrlKey ||
          event.metaKey ||
          event.altKey ||
          event.key.length !== 1
        ) {
          return;
        }
        // Univer handles its own first-key editor transition asynchronously.
        // Consume this native event, then insert it after its F2 path has put
        // the selection at the end; otherwise the first character lands at
        // offset zero before that transition completes.
        event.preventDefault();
        event.stopPropagation();
        cellEditActive = true;
        void univerAPI
          .executeCommand("sheet.operation.set-cell-edit-visible-f2", {
            visible: true,
            // Univer's DeviceInputEventType.Keyboard and KeyCode.F2. Asking
            // it to enter through its F2 path preserves the current cell and
            // puts the caret at its end before this key is inserted.
            eventType: 4,
            keycode: 113,
            unitId: workbook.getId(),
          })
          .then((opened) => {
            if (!opened) {
              cellEditActive = false;
              return;
            }
            globalThis.document.execCommand("insertText", false, event.key);
          });
      };
      const refreshSelectionAfterExternalClick = (event: PointerEvent) => {
        if (!(event.target instanceof Node) || container.contains(event.target)) return;
        // Univer fades the selection when another dashboard control receives
        // focus. Reapplying the existing active cell redraws its outline but
        // deliberately leaves focus with the control the user clicked.
        requestAnimationFrame(() => {
          if (disposed) return;
          const sheet = workbook.getActiveSheet();
          const activeCell = sheet?.getActiveCell();
          // `getActiveCell()` returns a range without its unit and sheet ids,
          // which `setActiveSelection` rejects. Address the same cell anew.
          if (sheet && activeCell) {
            sheet.setActiveSelection(sheet.getRange(activeCell.getRow(), activeCell.getColumn()));
          }
        });
      };
      container.addEventListener("pointerdown", trackFormulaBarFocus, true);
      container.addEventListener("keydown", startAppendingToCell, true);
      globalThis.document.addEventListener("pointerdown", refreshSelectionAfterExternalClick, true);
      globalThis.document.addEventListener("input", onFormulaBarInput, true);
      // `SheetValueChanged` is the typed-sheet event. In particular it fires
      // for a number committed from the in-cell editor, which is not reliable
      // to infer from the generic command stream alone.
      const valueChanges = univerAPI.addEvent(univerAPI.Event.SheetValueChanged, queuePersistence);
      const edits = univerAPI.addEvent(univerAPI.Event.SheetEditEnded, (event) => {
        cellEditActive = false;
        // Ignore Esc/cancel: only a confirmed edit can have left spreadsheet
        // data worth serializing. The value-change event captures the final
        // value even when Univer emits this edit-ended event slightly earlier.
        if (event.isConfirm) queuePersistence();
      });
      const changes = workbook.onCommandExecuted(() => queuePersistence());
      disposeUniver = () => {
        applySources.current = undefined;
        changes.dispose();
        edits.dispose();
        valueChanges.dispose();
        container.removeEventListener("pointerdown", trackFormulaBarFocus, true);
        container.removeEventListener("keydown", startAppendingToCell, true);
        globalThis.document.removeEventListener(
          "pointerdown",
          refreshSelectionAfterExternalClick,
          true,
        );
        globalThis.document.removeEventListener("input", onFormulaBarInput, true);
        cancelAnimationFrame(readyFrame);
        clearTimeout(formulaBarTimer);
        if (saveFrame !== undefined) {
          cancelAnimationFrame(saveFrame);
          persistWorkbook(true);
        }
        // Univer renders a nested React root. Deferring disposal avoids tearing
        // it down in the middle of React's parent cleanup phase.
        queueMicrotask(() => {
          univer.dispose();
          container.remove();
        });
      };
    });

    return () => {
      disposed = true;
      disposeUniver?.();
      if (!disposeUniver) container.remove();
    };
  }, [config.hideWidgetHeader, initialDocument, initialExternalSources, legacyColumns]);

  useEffect(() => {
    applySources.current?.(externalSources.sources);
  }, [externalSources.sources]);

  return <Box ref={hostRef} h="100%" style={{ minHeight: 0, overflow: "hidden" }} />;
};

const TableView = ({ config, dashboardIsTemplate, updateConfig }: WidgetViewProps<TableConfig>) => {
  const { value, update, flush, status } = useWidgetDocument({
    config,
    updateConfig,
    dashboardIsTemplate,
    document: widgetDocument,
  });
  const savedByThisView = useRef<string | undefined>(undefined);
  const renderedDocument = useRef(documentSignature(value));
  // The first event fetch supplies the document used to mount Univer. It is
  // not a remote edit and must not cause a second, destructive mount.
  const initialDocumentPending = useRef(Boolean(config.eventId));
  const [remoteRevision, setRemoteRevision] = useState(0);
  const [referenceHelpOpen, setReferenceHelpOpen] = useState(false);
  const valueSignature = documentSignature(value);
  const sheetName = tableReferenceName(config) || "Table";
  const externalSources = useExternalTableSources(
    value,
    { name: sheetName, eventId: config.eventId },
    config.disableReferences,
  );
  // Mount once, with every source sheet present: mounting before the sources
  // arrive meant building the whole Univer instance twice on every load. A
  // source named later, by a new formula, remounts once it has loaded.
  const documentBlocked = status === "loading" || status === "unavailable";
  const sourcesSettled = useRef(false);
  if (!documentBlocked && !externalSources.loading) sourcesSettled.current = true;
  const sourcesLoading = externalSources.loading && !sourcesSettled.current;

  // `useEventDocument` reflects local saves and SSE updates through the same
  // value. Do not recreate Univer after our own save, but do reload when an
  // external editor wins the event-chain update.
  useEffect(() => {
    if (valueSignature === renderedDocument.current) return;
    renderedDocument.current = valueSignature;
    if (valueSignature === savedByThisView.current) {
      initialDocumentPending.current = false;
      return;
    }
    if (initialDocumentPending.current) {
      initialDocumentPending.current = false;
      return;
    }
    setRemoteRevision((revision) => revision + 1);
  }, [valueSignature]);

  const onDocumentChange = (next: TableDoc, final = false) => {
    savedByThisView.current = documentSignature(next);
    renderedDocument.current = savedByThisView.current;
    update(next);
    if (final) flush();
  };

  const blocked = documentBlocked || sourcesLoading;
  const tableKey = [
    remoteRevision,
    tableColumnCount(config.columnCount),
    tableRowCount(config.rowCount),
    config.hideRowNumbers,
    config.hideColumnHeaders,
    config.hideWidgetHeader,
    config.title ?? "",
    sheetName,
    // Only a hidden sheet being added, removed or renamed needs a new
    // workbook. A new revision of a source is written into the running one.
    externalSources.layoutKey,
  ].join(":");

  return (
    <Box h="100%" style={{ position: "relative", minHeight: 0, isolation: "isolate" }}>
      {blocked ? (
        <Box p="sm">
          <Text c="dimmed" fz="sm">
            {sourcesLoading && status !== "unavailable"
              ? DOC_STATUS_LABEL.loading
              : DOC_STATUS_LABEL[status]}
          </Text>
        </Box>
      ) : (
        <Spreadsheet
          key={tableKey}
          document={value}
          config={config}
          sheetName={sheetName}
          externalSources={externalSources}
          onDocumentChange={onDocumentChange}
          onShowReferenceHelp={() => setReferenceHelpOpen(true)}
        />
      )}
      {/* A function sign, not a second (i): the widget's own (i) beside it says
          what the table is, this one opens formula help. */}
      <WidgetHeaderAction>
        <Tooltip
          label="Formula help: common functions and how to use cells of other tables"
          openDelay={300}
          multiline
          maw={260}
        >
          <ActionIcon
            variant="subtle"
            color="gray"
            size="sm"
            aria-label="Formula help"
            onClick={() => setReferenceHelpOpen(true)}
          >
            <IconMathFunction size={16} stroke={1.5} />
          </ActionIcon>
        </Tooltip>
      </WidgetHeaderAction>
      <ReferenceHelp
        opened={referenceHelpOpen}
        onClose={() => setReferenceHelpOpen(false)}
        sheetName={tableReferenceName(config)}
        referencesDisabled={config.disableReferences}
      />
      {!blocked && (
        <Text
          c="dimmed"
          fz="xs"
          ta="right"
          mih="1.2em"
          role="status"
          style={{
            position: "absolute",
            right: 6,
            bottom: 4,
            zIndex: 10,
            pointerEvents: "none",
          }}
        >
          {DOC_STATUS_LABEL[status]}
        </Text>
      )}
    </Box>
  );
};

export default TableView;
