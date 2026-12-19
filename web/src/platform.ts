/** The modifier key shown in shortcut hints: ⌘ on a Mac, Ctrl elsewhere. */
export const MOD =
  typeof navigator !== "undefined" && navigator.platform.includes("Mac") ? "⌘" : "Ctrl";
