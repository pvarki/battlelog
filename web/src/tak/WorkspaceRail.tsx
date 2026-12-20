import { Button, Drawer, Indicator, UnstyledButton } from "@mantine/core";
import {
  IconAddressBook,
  IconBell,
  IconBook,
  IconChecklist,
  IconClipboardList,
  IconDownload,
  IconDrone,
  IconFolders,
  IconGridDots,
  IconMap,
  IconMessage,
  IconSettings,
  IconStack2,
  IconUpload,
} from "@tabler/icons-react";
import { Fragment, useRef, useState } from "react";
import { AppInfo } from "../components/AppInfo.tsx";
import { exportSettings, useSettingsImport } from "./settings-files.tsx";

type Drawer = { label: string; title?: string; Icon: typeof IconMap };

/** ATAK's names: the rail label, and the panel title where ATAK's differs. */
export const DRAWERS = {
  items: { label: "Overlays", title: "Overlay Manager", Icon: IconStack2 },
  missions: { label: "Data Sync", Icon: IconFolders },
  notifications: { label: "Updates", Icon: IconBell },
  plans: { label: "Plans", Icon: IconClipboardList },
  drones: { label: "Drones", Icon: IconDrone },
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

const MobileMore = ({ onSettings }: { onSettings: () => void }) => {
  const [opened, setOpened] = useState(false);
  const pendingSettings = useRef(false);
  const settingsImport = useSettingsImport();
  return (
    <>
      <UnstyledButton
        className="tak-rail-button"
        aria-expanded={opened}
        aria-haspopup="dialog"
        onClick={() => setOpened(true)}
      >
        <IconGridDots size={20} />
        <span>More</span>
      </UnstyledButton>
      <Drawer
        opened={opened}
        onClose={() => setOpened(false)}
        position="bottom"
        size="auto"
        title="More"
        withCloseButton={false}
        onExitTransitionEnd={() => {
          if (pendingSettings.current) {
            pendingSettings.current = false;
            onSettings();
          }
        }}
      >
        <div className="tak-more-header">
          <span aria-hidden="true" />
          <Button variant="default" data-autofocus onClick={() => setOpened(false)}>
            Close
          </Button>
        </div>
        <AppInfo size={52} />
        <div className="tak-more-grid">
          <UnstyledButton
            onClick={() => {
              pendingSettings.current = true;
              setOpened(false);
            }}
          >
            <IconSettings />
            Settings
          </UnstyledButton>
          <UnstyledButton onClick={settingsImport.open}>
            <IconUpload />
            Import settings
          </UnstyledButton>
          <UnstyledButton onClick={exportSettings}>
            <IconDownload />
            Export settings
          </UnstyledButton>
        </div>
        {settingsImport.dialog}
      </Drawer>
    </>
  );
};

/** The map page's drawers, one button each, with unread counts. */
export const WorkspaceRail = ({
  ids,
  open,
  onToggle,
  badges,
  onMoreSettings,
  onGuide,
  shortcutOf,
}: {
  onMoreSettings?: () => void;
  /** Opens the map's guide; the rail's book button shows only with it. */
  onGuide?: () => void;
  /** The drawers on offer, in the rail's order. */
  ids: DrawerId[];
  open: DrawerId | null;
  onToggle: (id: DrawerId) => void;
  badges: Partial<Record<DrawerId, number>>;
  shortcutOf: (action: string) => string | undefined;
}) => (
  <nav className="tak-rail" aria-label="Map tools">
    {onMoreSettings && <MobileMore onSettings={onMoreSettings} />}
    {ids.map((id) => {
      const { label, Icon } = DRAWERS[id];
      const key = shortcutOf(`drawer.${id}`);
      return (
        <Fragment key={id}>
          {id === "settings" && onGuide && (
            // At the foot of the rail, above Settings: the map's book button.
            <UnstyledButton
              className="tak-rail-button"
              data-tour="help"
              data-end
              onClick={onGuide}
              title="Guide: The map"
            >
              <IconBook size={20} stroke={1.5} />
              <span>Guide</span>
            </UnstyledButton>
          )}
          <UnstyledButton
            className="tak-rail-button"
            data-drawer={id}
            data-end={(id === "settings" && !onGuide) || undefined}
            aria-pressed={open === id}
            onClick={() => onToggle(id)}
            title={key ? `${label} (${key})` : label}
          >
            <Indicator label={badges[id]} size={16} color="primary" disabled={!badges[id]}>
              <Icon size={20} stroke={1.5} />
            </Indicator>
            <span>{label}</span>
          </UnstyledButton>
        </Fragment>
      );
    })}
  </nav>
);
