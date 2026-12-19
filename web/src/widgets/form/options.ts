/** The config schema's limits on a field's choices. */
export const MAX_OPTIONS = 24;
const OPTION_MAX = 60;

/**
 * `options` plus the comma or line separated entries of `input`, without empty
 * or repeated ones. `dropped` counts those over the limit.
 */
export const addOptions = (
  options: string[],
  input: string,
): { options: string[]; dropped: number } => {
  const next = [...options];
  let dropped = 0;
  for (const part of input.split(/[,\n]/)) {
    const option = part.trim().slice(0, OPTION_MAX).trim();
    if (!option || next.includes(option)) continue;
    if (next.length >= MAX_OPTIONS) dropped++;
    else next.push(option);
  }
  return { options: next, dropped };
};

/** The choices on one line: the first few, then how many more. */
export const optionsSummary = (options: string[], shown = 3): string =>
  options.length > shown
    ? `${options.slice(0, shown).join(", ")}, +${options.length - shown} more`
    : options.join(", ");
