import { Select } from "@mantine/core";
import type { EventResponse } from "../../api.ts";
import { useOpendefencePlugins } from "../../opendefence-plugins.ts";
import type { CorridorRef } from "../drone-shared/model.ts";
import { useUavopsReading } from "../drone-shared/useUavops.ts";
import { corridorPicker, type TakCorridor, takCorridors } from "./corridors.ts";

type Props = {
  /** The typed `form-corridor-slot` records. */
  slots: Pick<EventResponse, "eventId" | "header" | "data">[];
  value: CorridorRef | undefined;
  onChange: (picked: CorridorRef | undefined) => void;
  disabled: boolean;
};

const Picker = ({ tak, slots, value, onChange, disabled }: Props & { tak?: TakCorridor[] }) => {
  const picker = corridorPicker(slots, tak, value);
  return (
    <Select
      label="Käytävä"
      clearable
      searchable
      disabled={disabled}
      data={picker.data}
      placeholder={picker.data.length ? "Valitse…" : "Ei vapaita"}
      value={picker.value}
      onChange={(v) => onChange(picker.pick(v))}
    />
  );
};

/** Reads the drone feed's corridors as the other drone views read the feeds; none while they are read or out of reach. */
const WithTak = (props: Props) => {
  const reading = useUavopsReading();
  return (
    <Picker
      {...props}
      tak={
        reading ? takCorridors(reading.shown.read.corridors, reading.setup, reading.now) : undefined
      }
    />
  );
};

/**
 * Kohdistus's Käytävä: the air corridors drawn on TAK that are open or upcoming, when this deployment has the
 * OpenDefence plugins support on, and the free corridor slots typed in Hallinta.
 */
export const CorridorSelect = (props: Props) =>
  useOpendefencePlugins() === true ? <WithTak {...props} /> : <Picker {...props} />;
