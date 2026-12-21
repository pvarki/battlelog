import type { DashboardResponse, Widget, WidgetPatch } from "../api.ts";
import { type ChildWidget, getWidget, mapChildWidgets } from "./registry.ts";
import { loadWidgetDocument, widgetEventPointers, withoutEventId } from "./transfer.ts";

type Documents = DashboardResponse["templateEvents"];

/** Remap first so two tab groups can reuse a child id without mixing up their documents. */
export const duplicateWidgets = async (widgets: Widget[], snapshots: Documents = []) => {
  const documents = new Map<string, Documents[number]>();
  const copy = <T extends ChildWidget>(widget: T): T => {
    const id = crypto.randomUUID();
    const snapshot = snapshots.find((doc) => doc.widgetId === widget.id);
    if (snapshot && getWidget(widget.type)?.document) {
      documents.set(id, { ...snapshot, widgetId: id });
    }
    return { ...widget, id, config: mapChildWidgets(widget, copy) };
  };
  const copies = widgets.map(copy);
  const live = await Promise.all(
    widgetEventPointers(copies).map((pointer) =>
      loadWidgetDocument(pointer, documents.get(pointer.widgetId)),
    ),
  );
  for (const doc of live) documents.set(doc.widgetId, doc);

  // Only owned documents get new ids. Queries and bound fields still refer to live events.
  const unlink = <T extends ChildWidget>(widget: T): T => {
    const config = mapChildWidgets(widget, unlink);
    return {
      ...widget,
      config: getWidget(widget.type)?.document ? withoutEventId(config) : config,
    };
  };
  return { widgets: copies.map(unlink), templateEvents: [...documents.values()] };
};

export const duplicateWidget = async (
  widget: Widget,
  snapshots: Documents,
): Promise<WidgetPatch> => {
  const { widgets, templateEvents } = await duplicateWidgets([widget], snapshots);
  const copy = widgets[0]!;
  return templateEvents.length ? { ...copy, forkEvents: templateEvents } : copy;
};

export const isPendingCopy = (widget: WidgetPatch) => !!widget.forkEvents;
