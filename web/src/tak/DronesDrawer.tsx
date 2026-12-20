import { Tabs } from "@mantine/core";
import type { ReactNode } from "react";
import { CorridorsDrawer } from "./corridors/CorridorsDrawer.tsx";
import type { TakItem } from "./cot.ts";

/** What the Drones drawer's tabs draw on. */
export type DronesContext = {
  /** The live picture, shown feeds and the feed last used for corridors; a uid may come twice. */
  items: TakItem[];
  selectedUid: string | undefined;
  /** Selects the item and centres the map on it. */
  onPick: (item: TakItem) => void;
};

// More drone features are coming: each is one more entry here.
const TABS: { id: string; label: string; panel: (context: DronesContext) => ReactNode }[] = [
  { id: "corridors", label: "Corridors", panel: (context) => <CorridorsDrawer {...context} /> },
];

/** Drone tools, a tab each. */
export const DronesDrawer = (context: DronesContext) => (
  <Tabs defaultValue={TABS[0]?.id} keepMounted={false}>
    <Tabs.List mb="xs">
      {TABS.map(({ id, label }) => (
        <Tabs.Tab key={id} value={id}>
          {label}
        </Tabs.Tab>
      ))}
    </Tabs.List>
    {TABS.map(({ id, panel }) => (
      <Tabs.Panel key={id} value={id}>
        {panel(context)}
      </Tabs.Panel>
    ))}
  </Tabs>
);
