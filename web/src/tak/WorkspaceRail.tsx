import { Indicator, UnstyledButton } from "@mantine/core";
import {
  IconAddressBook,
  IconBell,
  IconChecklist,
  IconClipboardList,
  IconFolders,
  IconMap,
  IconMessage,
  IconSettings,
  IconStack2,
} from "@tabler/icons-react";

type Drawer = { label: string; title?: string; Icon: typeof IconMap };

/** ATAK's names: the rail label, and the panel title where ATAK's differs. */
export const DRAWERS = {
  items: { label: "Overlays", title: "Overlay Manager", Icon: IconStack2 },
  missions: { label: "Data Sync", Icon: IconFolders },
  notifications: { label: "Updates", Icon: IconBell },
  plans: { label: "Plans", Icon: IconClipboardList },
  layers: { label: "Maps", Icon: IconMap },
  chat: { label: "Chat", title: "GeoChat", Icon: IconMessage },
  contacts: { label: "Contacts", Icon: IconAddressBook },
  checklists: { label: "Checklists", Icon: IconChecklist },
  settings: { label: "Settings", Icon: IconSettings },
} satisfies Record<string, Drawer>;

export type DrawerId = keyof typeof DRAWERS;

export const DRAWER_IDS = Object.keys(DRAWERS) as DrawerId[];

export const panelTitle = (id: DrawerId) => {
  const drawer: Drawer = DRAWERS[id];
  return drawer.title ?? drawer.label;
};

/** Focuses a drawer's rail button, e.g. to hand focus back when the drawer closes. */
export const focusRailButton = (id: DrawerId) =>
  document.querySelector<HTMLElement>(`.tak-rail-button[data-drawer="${id}"]`)?.focus();

/** The map page's drawers, one button each, with unread counts. */
export const WorkspaceRail = ({
  open,
  onToggle,
  badges,
  shortcutOf,
}: {
  open: DrawerId | null;
  onToggle: (id: DrawerId) => void;
  badges: Partial<Record<DrawerId, number>>;
  shortcutOf: (action: string) => string | undefined;
}) => (
  <nav className="tak-rail" aria-label="Map tools">
    {DRAWER_IDS.map((id) => {
      const { label, Icon } = DRAWERS[id];
      const key = shortcutOf(`drawer.${id}`);
      return (
        <UnstyledButton
          key={id}
          className="tak-rail-button"
          data-drawer={id}
          data-end={id === "settings" || undefined}
          aria-pressed={open === id}
          onClick={() => onToggle(id)}
          title={key ? `${label} (${key})` : label}
        >
          <Indicator label={badges[id]} size={16} color="primary" disabled={!badges[id]}>
            <Icon size={20} stroke={1.5} />
          </Indicator>
          <span>{label}</span>
        </UnstyledButton>
      );
    })}
  </nav>
);
