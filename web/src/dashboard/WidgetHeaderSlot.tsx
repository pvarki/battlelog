import {
  createContext,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
  useContext,
  useEffect,
} from "react";
import { createPortal } from "react-dom";

/** Where a widget's own header buttons go: the header row's place before the widget menu. */
export type WidgetHeaderSlot = {
  /** Null while the header row isn't rendered. */
  element: HTMLElement | null;
  /** Counts the buttons asking for a place, so an untitled widget gets a header for them. */
  setActions: Dispatch<SetStateAction<number>>;
};

export const WidgetHeaderSlotContext = createContext<WidgetHeaderSlot | null>(null);

/**
 * A widget's own button in its header row, next to the widget menu. An untitled
 * widget has no header outside edit mode; rendering one of these gives it one.
 * A container passes the slot only to the child on show (see the tabs widget).
 */
export const WidgetHeaderAction = ({ children }: { children: ReactNode }) => {
  const slot = useContext(WidgetHeaderSlotContext);
  const setActions = slot?.setActions;
  useEffect(() => {
    if (!setActions) return;
    setActions((n) => n + 1);
    return () => setActions((n) => n - 1);
  }, [setActions]);
  return slot?.element ? createPortal(children, slot.element) : null;
};
