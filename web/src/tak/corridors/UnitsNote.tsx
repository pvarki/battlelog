import { Text } from "@mantine/core";
import { useNow } from "../../use-now.ts";
import { unitsNote, type UnitsState } from "./units.ts";

/**
 * Says where the unit list does not come from TAK's own setup: this browser's last copy standing in
 * while TAK doesn't answer or its answer can't be used, or the built-in company while no setup is
 * published. Nothing otherwise.
 */
export const UnitsNote = (
  state: Pick<UnitsState, "storedAt" | "builtIn" | "refused" | "damaged">,
) => {
  const now = useNow(60_000);
  const text = unitsNote(state, now);
  return text ? (
    <Text fz="xs" c="dimmed">
      {text}
    </Text>
  ) : null;
};
