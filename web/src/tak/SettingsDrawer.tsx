import {
  ActionIcon,
  Group,
  SegmentedControl,
  Select,
  Stack,
  Text,
  TextInput,
  UnstyledButton,
} from "@mantine/core";
import {
  IconAdjustments,
  IconArrowLeft,
  IconBell,
  IconChevronRight,
  IconDownload,
  IconIcons,
  IconKeyboard,
  IconSearch,
  IconTrash,
  IconUpload,
  IconUsersGroup,
} from "@tabler/icons-react";
import { type ComponentType, type ReactNode, useState } from "react";
import { ConfirmDialog } from "../components/ConfirmDialog.tsx";
import { SectionHeading } from "../components/SectionHeading.tsx";
import { clearAllTakData } from "./clear-content.ts";
import { COORD_FORMATS, type CoordFormat } from "./coords.ts";
import { BRIGHTNESS, DENSITY } from "./display.ts";
import { BrightnessControl, DensityControl } from "./DisplayControls.tsx";
import { ShortcutsSection } from "./keys/ShortcutsSection.tsx";
import { useKeymap } from "./keys/useKeymap.ts";
import { GroupsSection } from "./map/GroupsSection.tsx";
import { useIconsets } from "./map/iconsets.ts";
import { IconsetsSection } from "./map/IconsetsSection.tsx";
import { isNorthRef, NORTH_REFS } from "./north.ts";
import { NoticeKindsSection } from "./notifications/NoticeKindsSection.tsx";
import { SettingRow, ToggleRow } from "./panel.tsx";
import { setPictureSaving } from "./session.ts";
import type { MapSettings } from "./settings.ts";
import { searchSettings } from "./settings-search.ts";
import { ANGLE_UNITS, DISTANCE_UNITS, isAngleUnit, isDistanceUnit } from "./units.ts";

type Props = {
  settings: MapSettings;
  /** This connection's uid on TAK; undefined without a callsign. */
  clientUid: string | undefined;
  /** Developer tools; only passed in dev builds. */
  children?: ReactNode;
  /** The page open, or undefined for the index. */
  page: SettingsPage | undefined;
  onPage: (page: SettingsPage | undefined) => void;
  onImport: () => void;
  onExport: () => void;
};

export type SettingsPage = "general" | "notifications" | "groups" | "iconsets" | "shortcuts";

const PAGES: Record<
  SettingsPage,
  { title: string; detail: string; Icon: ComponentType<{ size?: number }> }
> = {
  general: {
    title: "General",
    detail: "Coordinates, units, brightness, control size",
    Icon: IconAdjustments,
  },
  notifications: {
    title: "Notifications",
    detail: "Which updates pop up and sound",
    Icon: IconBell,
  },
  groups: {
    title: "TAK groups",
    detail: "Who you send to and receive from",
    Icon: IconUsersGroup,
  },
  iconsets: { title: "Icon sets", detail: "ATAK icons for markers", Icon: IconIcons },
  shortcuts: {
    title: "Keyboard shortcuts",
    detail: "Keys for the map's actions",
    Icon: IconKeyboard,
  },
};

const General = ({ settings }: { settings: MapSettings }) => (
  <Stack gap={2}>
    <SettingRow label="Coordinate format" hint="How positions are shown and typed">
      <Select
        size="xs"
        w={190}
        aria-label="Coordinate format"
        data={Object.entries(COORD_FORMATS).map(([value, label]) => ({ value, label }))}
        value={settings.coordFormat}
        onChange={(value) => value && settings.setCoordFormat(value as CoordFormat)}
        allowDeselect={false}
        comboboxProps={{ withinPortal: true }}
      />
    </SettingRow>
    <SettingRow label="North reference" hint="The north bearings are measured from">
      <Select
        size="xs"
        w={190}
        aria-label="North reference"
        data={Object.entries(NORTH_REFS).map(([value, { name }]) => ({ value, label: name }))}
        value={settings.northRef}
        onChange={(value) => isNorthRef(value) && settings.setNorthRef(value)}
        allowDeselect={false}
        comboboxProps={{ withinPortal: true }}
      />
    </SettingRow>
    <SettingRow label="Map brightness" hint="Dim darkens any map; Night also lowers colour">
      <div style={{ width: 190 }}>
        <BrightnessControl value={settings.brightness} onChange={settings.setBrightness} />
      </div>
    </SettingRow>
    <SettingRow
      label="Control size"
      hint="Touch: 44 px controls for a finger or glove. Automatic picks it on a touch screen."
    >
      <DensityControl value={settings.density} onChange={settings.setDensity} />
    </SettingRow>
    <SettingRow label="Bearings" hint="Degrees, or mils (6000 to a turn)">
      <SegmentedControl
        size="xs"
        w={190}
        aria-label="Bearings"
        data={Object.entries(ANGLE_UNITS).map(([value, label]) => ({ value, label }))}
        value={settings.angleUnit}
        onChange={(value) => isAngleUnit(value) && settings.setAngleUnit(value)}
      />
    </SettingRow>
    <SettingRow label="Distances" hint="Ranges, rings and measurements everywhere">
      <SegmentedControl
        size="xs"
        w={190}
        aria-label="Distances"
        data={Object.entries(DISTANCE_UNITS).map(([value, label]) => ({ value, label }))}
        value={settings.distanceUnit}
        onChange={(value) => isDistanceUnit(value) && settings.setDistanceUnit(value)}
      />
    </SettingRow>
    <ToggleRow
      label="Keep the TAK picture in this browser"
      hint="The map opens with it and fetches only what's new. Off deletes the saved copy."
      checked={settings.savePicture}
      onChange={() => {
        const keep = !settings.savePicture;
        settings.setSavePicture(keep);
        void setPictureSaving(keep);
      }}
    />
  </Stack>
);

type Row = {
  id: string;
  title: string;
  detail?: string;
  Icon: ComponentType<{ size?: number }>;
  value?: string;
  onClick: () => void;
  danger?: boolean;
};

const RowButton = ({ title, detail, Icon, value, onClick, danger }: Row) => (
  <UnstyledButton className="tak-row" onClick={onClick}>
    <Group gap="sm" wrap="nowrap">
      <Icon size={16} />
      <Stack gap={0} style={{ flex: 1, minWidth: 0 }}>
        <Text fz="sm" c={danger ? "danger.4" : undefined}>
          {title}
        </Text>
        {detail && (
          <Text fz="xs" c="dimmed" truncate>
            {detail}
          </Text>
        )}
      </Stack>
      {value && (
        <Text fz="xs" c="dimmed" ta="right" className="tak-settings-value">
          {value}
        </Text>
      )}
      <IconChevronRight size={14} />
    </Group>
  </UnstyledButton>
);

const SECTIONS: { title: string; pages: SettingsPage[] }[] = [
  { title: "Display", pages: ["general", "notifications", "shortcuts"] },
  { title: "TAK", pages: ["groups", "iconsets"] },
];

/** How this browser's TAK client behaves: a searchable index of settings pages, each opened on its own. */
export const SettingsDrawer = ({
  settings,
  clientUid,
  children,
  page,
  onPage: setPage,
  onImport,
  onExport,
}: Props) => {
  const [query, setQuery] = useState("");
  const [clearing, setClearing] = useState(false);
  const { overrides } = useKeymap();
  const { sets } = useIconsets();
  const changedKeys = Object.keys(overrides).length;
  const summary: Record<SettingsPage, string> = {
    general: [
      COORD_FORMATS[settings.coordFormat],
      NORTH_REFS[settings.northRef].name,
      ANGLE_UNITS[settings.angleUnit],
      DISTANCE_UNITS[settings.distanceUnit],
    ].join(" · "),
    notifications: "",
    groups: "",
    iconsets: sets.length ? `${sets.length} imported` : "None",
    shortcuts: changedKeys ? `${changedKeys} changed` : "Defaults",
  };
  const pageRow = (id: SettingsPage): Row => ({
    id,
    ...PAGES[id],
    value: summary[id] || undefined,
    onClick: () => setPage(id),
  });
  const general = (label: string, value: string, keywords: string[] = []) => ({
    id: `general:${label}`,
    title: label,
    detail: "General",
    Icon: IconAdjustments,
    value,
    onClick: () => setPage("general"),
    label,
    where: "General",
    keywords,
  });
  const dataRows: Row[] = [
    {
      id: "import",
      title: "Import",
      detail: "Packages, maps, overlays, icon sets, settings",
      Icon: IconUpload,
      onClick: onImport,
    },
    {
      id: "export",
      title: "Export and backup",
      detail: "Items, feeds, plans; the settings file",
      Icon: IconDownload,
      onClick: onExport,
    },
    {
      id: "clear",
      title: "Clear content",
      detail: "Remove TAK data from this browser",
      Icon: IconTrash,
      onClick: () => setClearing(true),
      danger: true,
    },
  ];
  const searchable = [
    general("Coordinate format", COORD_FORMATS[settings.coordFormat], [
      "mgrs",
      "units",
      "position",
    ]),
    general("North reference", NORTH_REFS[settings.northRef].name, ["true", "magnetic", "grid"]),
    general("Map brightness", BRIGHTNESS[settings.brightness], ["day", "dim", "night"]),
    general("Control size", DENSITY[settings.density], ["density", "touch", "glove"]),
    general("Bearings", ANGLE_UNITS[settings.angleUnit], ["units", "mils", "degrees"]),
    general("Distances", DISTANCE_UNITS[settings.distanceUnit], ["units", "metric", "imperial"]),
    general("Keep the TAK picture", settings.savePicture ? "On" : "Off", ["cache", "offline"]),
    ...(Object.keys(PAGES) as SettingsPage[]).map((id) => ({
      ...pageRow(id),
      label: PAGES[id].title,
      where: PAGES[id].detail,
    })),
    ...dataRows.map((row) => ({ ...row, label: row.title, where: row.detail ?? "" })),
  ];
  const found = query.trim() ? searchSettings(searchable, query) : undefined;
  const showDeveloper = !!children && !!found && /^dev/i.test(query.trim());

  return (
    <Stack gap="md">
      <ConfirmDialog
        opened={clearing}
        onClose={() => setClearing(false)}
        title="Clear all TAK data in this browser?"
        confirmLabel="Clear now"
        typeToConfirm="CLEAR"
        onConfirm={clearAllTakData}
      >
        Plans, imported icon sets, offline maps, chat history, the saved picture, notices and all
        map settings are permanently erased from this browser. Events on the BattleLog server and
        data on the TAK server are not touched. Every open BattleLog tab reloads.
      </ConfirmDialog>

      {page ? (
        <Stack gap="sm">
          <Group gap="xs" wrap="nowrap">
            <ActionIcon
              variant="subtle"
              color="gray"
              onClick={() => setPage(undefined)}
              aria-label="Back to settings"
            >
              <IconArrowLeft size={16} />
            </ActionIcon>
            <Text fw={600} fz="sm">
              {PAGES[page].title}
            </Text>
          </Group>
          {page === "general" && <General settings={settings} />}
          {page === "notifications" && <NoticeKindsSection />}
          {page === "groups" && <GroupsSection clientUid={clientUid} />}
          {page === "iconsets" && <IconsetsSection />}
          {page === "shortcuts" && <ShortcutsSection />}
        </Stack>
      ) : (
        <Stack gap="sm">
          <TextInput
            size="xs"
            leftSection={<IconSearch size={14} />}
            placeholder="Search settings"
            aria-label="Search settings"
            value={query}
            onChange={(e) => setQuery(e.currentTarget.value)}
          />
          {found ? (
            found.length === 0 && !showDeveloper ? (
              <Text fz="xs" c="dimmed" px={6}>
                No setting matches “{query.trim()}”.
              </Text>
            ) : (
              <Stack gap={2}>
                {found.map((row) => (
                  <RowButton key={row.id} {...row} />
                ))}
              </Stack>
            )
          ) : (
            <>
              {SECTIONS.map(({ title, pages }) => (
                <Stack key={title} gap={2}>
                  <SectionHeading>{title}</SectionHeading>
                  {pages.map((id) => (
                    <RowButton key={id} {...pageRow(id)} />
                  ))}
                </Stack>
              ))}
              <Stack gap={2}>
                <SectionHeading>Data</SectionHeading>
                {dataRows.map((row) => (
                  <RowButton key={row.id} {...row} />
                ))}
              </Stack>
            </>
          )}
        </Stack>
      )}

      {!page && showDeveloper && (
        <Stack gap={6}>
          <SectionHeading>Developer</SectionHeading>
          {children}
        </Stack>
      )}
    </Stack>
  );
};
