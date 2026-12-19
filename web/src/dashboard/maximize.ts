/**
 * The dashboard's maximized widget: one widget filling the grid area. It is a
 * view state only — never saved, never in undo history.
 */

/** The widget filling the grid, and the grid's scroll offset when it began. */
export type MaximizedSlot = { id: string; top: number };

/**
 * The widget actually shown maximized: arranging needs the whole grid, so none
 * in edit mode, and a widget that's gone (removed, undone away) can't be.
 */
export const maximizedWidgetId = (
  slot: MaximizedSlot | null,
  editMode: boolean,
  widgets: readonly { id: string }[],
): string | null => (slot && !editMode && widgets.some((w) => w.id === slot.id) ? slot.id : null);

const isShown = (el: Element): boolean => {
  // checkVisibility is Chrome 105 / Firefox 106 / Safari 17.4; its
  // visibilityProperty came later, so the older alias rides along.
  // Typed as always present, so read it through Partial to keep the fallback.
  if ((el as Partial<Element>).checkVisibility) {
    return el.checkVisibility({ visibilityProperty: true, checkVisibilityCSS: true });
  }
  // display:none (here or above) leaves no boxes; visibility inherits.
  const view = el.ownerDocument.defaultView;
  return el.getClientRects().length > 0 && view?.getComputedStyle(el).visibility !== "hidden";
};

/**
 * Whether this keydown should restore the maximized widget: a plain Esc, not
 * one meant for someone else — a field, or an open dialog, popover, menu or
 * dropdown. Run it in the capture phase, so those are still open when it looks.
 */
export const escapeRestoresMaximized = (e: KeyboardEvent, doc: Document): boolean => {
  if (e.key !== "Escape" || e.defaultPrevented) return false;
  const target = e.target as HTMLElement | null;
  if (target?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName ?? "")) {
    return false;
  }
  // Some comboboxes keep their listbox mounted while closed: only shown ones count.
  const overlays = doc.querySelectorAll('[role="dialog"], [role="menu"], [role="listbox"]');
  return ![...overlays].some(isShown);
};
