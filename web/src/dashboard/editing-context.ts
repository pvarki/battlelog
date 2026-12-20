import { createContext, useContext } from "react";
import { pointToDone } from "./panel-state.ts";

/**
 * Whether the widget around you is being edited. Everything in it works but
 * sending: a form or a message keeps what was typed until editing is done.
 * False outside a desktop view, where there is no Done button to press.
 */
export const EditingContext = createContext(false);

/** Asked before sending: true, having pointed to Done, while editing. */
export const useHeldForDone = () => {
  const editing = useContext(EditingContext);
  return () => {
    if (editing) pointToDone();
    return editing;
  };
};
