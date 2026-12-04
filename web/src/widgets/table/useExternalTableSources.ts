import { useState } from "react";
import type { EventResponse } from "../../api.ts";
import { useDashboardWidgets } from "../../dashboard/DashboardWidgetsContext.ts";
import { useEventHeads } from "../../event-binding/useEventHeads.ts";
import { referenceDirectory, resolveSources } from "./references.ts";
import {
  type LegacySheetNames,
  parseTableDocument,
  type SourceSheet,
  type TableDoc,
} from "./workbook.ts";

/** A source that does not answer in this time shows as `#REF!` rather than blocking the table. */
const SOURCE_TIMEOUT_MS = 10_000;
/**
 * A failed load is tried again after this long, until it succeeds. Long on
 * purpose: every open table retries on its own, and SSE delivers any newer
 * version of the source anyway once it has loaded.
 */
const SOURCE_RETRY_MS = 30_000;

/** One parse per version: the same version comes back on every render. */
const parsed = new WeakMap<EventResponse, TableDoc>();
const tableDocument = (row: EventResponse): TableDoc => {
  let document = parsed.get(row);
  if (!document) {
    document = parseTableDocument(row.data);
    parsed.set(row, document);
  }
  return document;
};

export type ExternalTableSources = {
  /** Loaded tables for the workbook's hidden sheets. */
  sources: SourceSheet[];
  legacyNames: LegacySheetNames;
  /** Some referenced table has not answered yet. */
  loading: boolean;
  /**
   * Changes only when a hidden sheet must be added, removed or renamed. A new
   * revision of an existing source is written into the running workbook.
   */
  layoutKey: string;
};

/**
 * Loads the tables that `document`'s formulas name, and the tables those name
 * in turn, then follows their later versions over SSE. Names resolve through
 * the widgets of the dashboard on show (see `references.ts`).
 */
export const useExternalTableSources = (
  document: TableDoc,
  self: { name: string; eventId?: string },
  /** References turned off: no table is loaded, so other-table formulas show `#REF!`. */
  disabled = false,
): ExternalTableSources => {
  const widgets = useDashboardWidgets();
  // The closure of referenced tables grows as their documents arrive, so the
  // ids followed are those the previous render resolved.
  const [followed, setFollowed] = useState("");
  const { heads, failed } = useEventHeads(followed ? followed.split(",") : [], {
    retryMs: SOURCE_RETRY_MS,
    timeoutMs: SOURCE_TIMEOUT_MS,
  });

  // A deleted, never-saved or unreachable table resolves to `#REF!` (null).
  const documents: Record<string, TableDoc | null> = {};
  for (const [eventId, head] of Object.entries(heads)) {
    documents[eventId] = head ? tableDocument(head) : null;
  }
  for (const eventId of failed) documents[eventId] = null;

  const resolved = resolveSources({
    document,
    self,
    // Turned off, nothing resolves by name. Event-id references of the earlier
    // version still report their hidden sheet name, so a save keeps their ids
    // and turning references back on restores them.
    directory: referenceDirectory(disabled ? [] : widgets),
    documents,
  });
  const resolution = disabled ? { ...resolved, sources: [], missing: [] } : resolved;

  const referenced = resolution.sources
    .map(({ eventId }) => eventId)
    .sort()
    .join(",");
  if (referenced !== followed) setFollowed(referenced);

  const sources: SourceSheet[] = [];
  for (const { sheetName, eventId } of resolution.sources) {
    const source = documents[eventId];
    if (source) sources.push({ sheetName, eventId, document: source });
  }
  return {
    sources,
    legacyNames: resolution.legacyNames,
    loading: resolution.missing.length > 0,
    layoutKey: sources.map(({ sheetName, eventId }) => `${eventId}=${sheetName}`).join("|"),
  };
};
