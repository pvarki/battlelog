import { Kbd, Menu, Modal, UnstyledButton } from "@mantine/core";
import {
  IconArrowBackUp,
  IconCamera,
  IconChevronDown,
  IconCircle,
  IconCircles,
  IconDrone,
  IconLasso,
  IconLine,
  IconPencil,
  IconPointer,
  IconPolygon,
  IconRectangle,
  IconRoute,
  IconRuler2,
  IconRulerMeasure,
  IconTarget,
  IconVectorTriangle,
} from "@tabler/icons-react";
import { useEffect, useState } from "react";
import type { TacticalGraphic } from "./tactical-graphics.ts";
import { TacticalGraphicPicker } from "./TacticalGraphicPicker.tsx";
import { type Tool, TOOLS } from "./useDrawing.ts";

type Entry = {
  id: string;
  label: string;
  icon: typeof IconLine;
  /** Picks the entry while the menu is open; ATAK's Drawing Tools order for the shapes. */
  key?: string;
  /** Draws, so it needs somewhere to write. */
  draws?: boolean;
};

const tool = (id: Tool, icon: typeof IconLine, key: string): Entry => ({
  id,
  label: TOOLS[id].label,
  icon,
  key,
  draws: true,
});

const DRONE_TOOLS = "Drone tools";

const SECTIONS: { title: string; entries: Entry[] }[] = [
  {
    title: "Shapes",
    entries: [
      tool("line", IconLine, "1"),
      tool("polygon", IconPolygon, "2"),
      tool("rectangle", IconRectangle, "3"),
      tool("circle", IconCircle, "4"),
    ],
  },
  {
    title: "Routes and graphics",
    entries: [
      tool("route", IconRoute, "7"),
      {
        id: "graphic",
        label: "Tactical graphic…",
        icon: IconVectorTriangle,
        key: "8",
        draws: true,
      },
    ],
  },
  {
    // Their own section, so later drone tools are added to this one list.
    title: DRONE_TOOLS,
    entries: [tool("corridor", IconDrone, "k")],
  },
  {
    title: "Measure",
    entries: [
      { id: "rab", label: "R&B line", icon: IconRuler2, key: "r" },
      { id: "measure", label: "Measure distance and area", icon: IconRulerMeasure },
      tool("rings", IconCircles, "g"),
      tool("bullseye", IconTarget, "u"),
    ],
  },
  {
    title: "On the map",
    entries: [
      { id: "mapImage", label: "Map image…", icon: IconCamera },
      { id: "lasso", label: "Select with lasso", icon: IconLasso, key: "q" },
      { id: "laser", label: "Laser pointer", icon: IconPointer, key: "l" },
    ],
  },
];


type Props = {
  opened: boolean;
  onChange: (opened: boolean) => void;
  /** Something from the menu is under way. */
  active: boolean;
  /** Why drawing is unavailable, or undefined when it is. */
  disabledReason: string | undefined;
  /** Whether the drone tools are offered: only where the OpenDefence plugins are used. */
  droneTools: boolean;
  onChoose: (tool: Tool) => void;
  onChooseGraphic: (graphic: TacticalGraphic) => void;
  onMeasure: () => void;
  onRab: () => void;
  onLasso: () => void;
  onLaser: () => void;
  mapImage: { run: () => void; disabledReason?: string } | undefined;
  undo: { run: () => void; reason: string | undefined };
  /** The key that opens the menu, shown on its button. */
  shortcut: string | undefined;
  /** A phone: icon only. */
  compact: boolean;
};

/** Everything drawn that isn't a marker, the measuring tools and the map image, in one menu. */
export const DrawMenu = ({
  opened,
  onChange,
  active,
  disabledReason,
  droneTools,
  onChoose,
  onChooseGraphic,
  onMeasure,
  onRab,
  onLasso,
  onLaser,
  mapImage,
  undo,
  shortcut,
  compact,
}: Props) => {
  const [picking, setPicking] = useState(false);
  const sections = SECTIONS.filter((s) => droneTools || s.title !== DRONE_TOOLS);
  const entries = sections.flatMap((s) => s.entries);

  const reasonFor = (entry: Entry) =>
    entry.draws
      ? disabledReason
      : entry.id === "mapImage"
        ? mapImage
          ? mapImage.disabledReason
          : "Not available"
        : undefined;

  const run = (entry: Entry) => {
    onChange(false);
    if (entry.id === "graphic") return setPicking(true);
    if (entry.id === "measure") return onMeasure();
    if (entry.id === "rab") return onRab();
    if (entry.id === "lasso") return onLasso();
    if (entry.id === "laser") return onLaser();
    if (entry.id === "mapImage") return mapImage?.run();
    onChoose(entry.id as Tool);
  };

  // Wherever focus is while the menu is open: on the map the digits open drawers.
  useEffect(() => {
    if (!opened) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const entry = entries.find((en) => en.key === e.key.toLowerCase());
      if (!entry) return;
      e.preventDefault();
      if (!reasonFor(entry)) run(entry);
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  });

  return (
    <>
      <Menu opened={opened} onChange={onChange} position="bottom-start" width={248} withinPortal>
        <Menu.Target>
          <UnstyledButton
            className="tak-draw-toggle"
            aria-pressed={active}
            title={shortcut ? `Draw (${shortcut.toUpperCase()})` : "Draw"}
            aria-label="Draw"
          >
            <IconPencil size={18} stroke={1.5} />
            {!compact && <span>Draw</span>}
            <IconChevronDown size={14} />
          </UnstyledButton>
        </Menu.Target>
        <Menu.Dropdown className="tak-draw-menu">
          {sections.map((section) => (
            <div key={section.title}>
              <Menu.Label>{section.title}</Menu.Label>
              {section.entries.map((entry) => {
                const reason = reasonFor(entry);
                return (
                  <Menu.Item
                    key={entry.id}
                    leftSection={<entry.icon size={14} />}
                    rightSection={
                      entry.key && !compact && <Kbd size="xs">{entry.key.toUpperCase()}</Kbd>
                    }
                    disabled={!!reason}
                    title={reason}
                    onClick={() => run(entry)}
                  >
                    {entry.label}
                  </Menu.Item>
                );
              })}
            </div>
          ))}
          <Menu.Divider />
          <Menu.Item
            leftSection={<IconArrowBackUp size={14} />}
            disabled={!!undo.reason}
            title={undo.reason}
            onClick={undo.run}
          >
            Undo the latest change
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>
      <Modal opened={picking} onClose={() => setPicking(false)} title="Tactical graphic" size="sm">
        <TacticalGraphicPicker
          value={undefined}
          onChange={(graphic) => {
            if (!graphic) return;
            setPicking(false);
            onChooseGraphic(graphic);
          }}
          disabledReason={disabledReason}
        />
      </Modal>
    </>
  );
};
