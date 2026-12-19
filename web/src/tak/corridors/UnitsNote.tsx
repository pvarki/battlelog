import { Text } from "@mantine/core";
import { formatClockHhmm } from "../../time.ts";
import type { UnitsState } from "./units.ts";

/**
 * Says where the unit list does not come from TAK's own setup: this browser's last copy standing in
 * while TAK doesn't answer, or the built-in company while no setup is published. Nothing otherwise.
 */
export const UnitsNote = ({ storedAt, builtIn }: Pick<UnitsState, "storedAt" | "builtIn">) => {
  const text =
    storedAt !== undefined
      ? `Units from ${formatClockHhmm(storedAt)}. TAK did not answer.`
      : builtIn
        ? "No unit list published. Built-in units in use."
        : undefined;
  return text ? (
    <Text fz="xs" c="dimmed">
      {text}
    </Text>
  ) : null;
};
