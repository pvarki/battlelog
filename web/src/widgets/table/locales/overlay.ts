type Tree = { [key: string]: string | Tree };

/**
 * Lays translated strings over a base locale, key by key at every depth.
 * Univer's own mergeLocales is shallow, so a partial translation would drop
 * the untranslated English strings beside it.
 */
export const overlayLocale = <T extends object>(base: T, overlay: Tree): T => {
  const out: Tree = { ...(base as Tree) };
  for (const [key, value] of Object.entries(overlay)) {
    const below = out[key];
    out[key] =
      typeof value === "object" && typeof below === "object" ? overlayLocale(below, value) : value;
  }
  return out as T;
};
