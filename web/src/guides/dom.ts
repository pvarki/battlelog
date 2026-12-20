/**
 * Finding and nudging the parts of the screen a guide step points at. Steps
 * name their targets by the labels and classes the app already has (the same
 * ones its tests use), or by a `data-tour` attribute where nothing else is
 * stable.
 */

const shown = (el: Element): el is HTMLElement => {
  if (!(el instanceof HTMLElement)) return false;
  const box = el.getBoundingClientRect();
  return box.width > 0 && box.height > 0 && getComputedStyle(el).visibility !== "hidden";
};

/** The first element on screen matching `selector`, optionally the one whose text includes `text`. */
export const visible = (selector: string, text?: string): HTMLElement | undefined =>
  [...document.querySelectorAll(selector)].find(
    (el): el is HTMLElement => shown(el) && (!text || (el.textContent ?? "").includes(text)),
  );

/** Resolves with `find()` once it finds something, or undefined after `timeout` ms. */
export const waitFor = <T>(find: () => T | undefined, timeout = 2000): Promise<T | undefined> =>
  new Promise((resolve) => {
    const start = performance.now();
    const poll = () => {
      const found = find();
      if (found !== undefined || performance.now() - start > timeout) resolve(found);
      else setTimeout(poll, 50);
    };
    poll();
  });

/** Lets an opening menu or dialog finish its transition before it is measured. */
export const settle = (ms = 220) => new Promise((resolve) => setTimeout(resolve, ms));

const MENU = ".mantine-Menu-dropdown";

/** Opens the Mantine menu whose target matches `selector`, and waits for its items. */
export const openMenu = async (selector: string) => {
  const target = visible(selector);
  if (!target) return;
  // Not aria-expanded: the guide sets that on whatever it lights up.
  if (!visible(MENU)) target.click();
  await waitFor(() => visible(`${MENU} [role=menuitem]`));
  await settle();
};

/** Resolves once nothing matches `selector` on screen, its closing transition included. */
const gone = (selector: string) => waitFor(() => (visible(selector) ? undefined : true), 1000);

/** Closes the menu `openMenu` opened, if it is still open. */
export const closeMenu = async (selector: string) => {
  if (visible(MENU)) visible(selector)?.click();
  await gone(MENU);
};

/** The open menu's item that reads `text`. */
export const menuItem = (text: string) => visible(`${MENU} [role=menuitem]`, text);

/** Closes the dialog on screen by its close button. */
export const closeDialog = async () => {
  visible(".mantine-Modal-content .mantine-Modal-close")?.click();
  await gone(".mantine-Modal-content");
};
