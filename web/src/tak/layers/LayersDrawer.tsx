import {
  ActionIcon,
  Box,
  Button,
  ColorSwatch,
  Group,
  Menu,
  Progress,
  ScrollArea,
  Slider,
  Stack,
  Tabs,
  Text,
  UnstyledButton,
} from "@mantine/core";
import { useFileDialog } from "@mantine/hooks";
import { notifications } from "@mantine/notifications";
import {
  IconArrowDown,
  IconArrowUp,
  IconCheck,
  IconDots,
  IconDownload,
  IconPencil,
  IconPlus,
  IconStack2,
  IconStar,
  IconTrash,
  IconUpload,
  IconX,
} from "@tabler/icons-react";
import type { Map as MapLibreMap } from "maplibre-gl";
import { useState } from "react";
import { ConfirmDialog } from "../../components/ConfirmDialog.tsx";
import { Placeholder } from "../../components/Placeholder.tsx";
import { SectionHeading } from "../../components/SectionHeading.tsx";
import { BrightnessControl } from "../DisplayControls.tsx";
import { LayerDialog } from "../event-layers/LayerDialog.tsx";
import type { EventLayer } from "../event-layers/layers.ts";
import { DEFAULT_BASEMAP, type MapSource } from "../map/basemaps.ts";
import { blockedAsHttp } from "../map/custom-sources.ts";
import { addOverlay, type MapOverlay, moveOverlay, validOverlays } from "../map/map-overlays.ts";
import { canSaveArea } from "../map/offline-area.ts";
import { removeOfflineMap } from "../map/offline-maps.ts";
import { overlayFits } from "../map/rasters.ts";
import { type RefusedMap, useRefusedTakMaps } from "../map/tak-sources.ts";
import { PanelActions, PanelFooter, PanelMenu, ToggleRow } from "../panel.tsx";
import type { MapSettings } from "../settings.ts";
import { AddMapDialog } from "./AddMapDialog.tsx";
import { importPackage, ImportPackageDialog, type PackageSummary } from "./ImportPackageDialog.tsx";
import { useSaveArea } from "./save-area.ts";
import { SavedViews } from "./SavedViews.tsx";

type Props = {
  settings: MapSettings;
  sources: MapSource[];
  /** The map on screen, for saving the visible area offline. */
  map?: MapLibreMap;
  basemap: MapSource;
  /** The shared BattleLog layers; null while loading. */
  eventLayers: EventLayer[] | null;
  /** Layers that hit the fetch limit, so some events aren't drawn. */
  truncated: ReadonlySet<string>;
};

const NOT_OVER_THIS_BACKGROUND =
  "Its tiles are cut in another projection than the background map's (the Finnish maps are drawn in ETRS-TM35FIN), so it can't be drawn over it";

const ORIGIN_NOTE: Partial<Record<MapSource["origin"], string>> = {
  tak: "From TAK",
  offline: "Offline",
};

type Tab = "maps" | "offline" | "favourites";

/** ATAK's Maps and Favourites: the maps under the items, what's kept offline, and saved views. */
export const LayersDrawer = ({
  settings,
  sources,
  map,
  basemap,
  eventLayers,
  truncated,
}: Props) => {
  const [tab, setTab] = useState<Tab>("maps");
  const [editing, setEditing] = useState<{ layer?: EventLayer }>();
  const [addingMap, setAddingMap] = useState(false);
  const [removing, setRemoving] = useState<MapSource>();
  const saving = useSaveArea(map);
  const [imported, setImported] = useState<PackageSummary>();
  const packageDialog = useFileDialog({
    accept: ".zip,application/zip",
    multiple: false,
    resetOnOpen: true,
    onChange: (files) => {
      const file = files?.[0];
      if (!file) return;
      importPackage(file, settings, sources).then(setImported, (err: unknown) =>
        notifications.show({
          color: "danger",
          title: "Couldn't import package",
          message: err instanceof Error ? err.message : String(err),
        }),
      );
    },
  });
  const shown = settings.shownEventLayers;
  const refused = useRefusedTakMaps();
  const offline = sources.filter((s) => s.origin === "offline");

  const remove = (source: MapSource) => {
    if (settings.basemap === source.id) settings.setBasemap(DEFAULT_BASEMAP);
    settings.setOverlays((list) => list.filter((o) => o.id !== source.id));
    if (source.origin === "offline") void removeOfflineMap(source);
    else settings.setCustomSources((list) => list.filter((s) => s.id !== source.id));
  };
  const setOverlays = (change: (list: MapOverlay[]) => MapOverlay[]) =>
    settings.setOverlays((list) => change(validOverlays(list)));

  const savingProgress = saving.progress && (
    <Stack gap={4} px={6} pt={4}>
      <Text fz="xs" c="dimmed">
        Saving this area of {saving.progress.source.label}…
      </Text>
      <Group gap="xs" wrap="nowrap">
        <Progress
          value={(saving.progress.done / saving.progress.total) * 100}
          style={{ flex: 1 }}
        />
        <Button size="compact-xs" variant="subtle" color="gray" onClick={saving.cancel}>
          Cancel
        </Button>
      </Group>
    </Stack>
  );

  const mapsTab = (
    <Stack gap="md">
      <Stack gap={2}>
        <SectionHeading>Background map</SectionHeading>
        <div role="radiogroup" aria-label="Background map">
          {sources.map((source) => (
            <MapRow
              key={source.id}
              source={source}
              isBasemap={source.id === basemap.id}
              onTop={settings.overlays.some((o) => o.id === source.id)}
              fitsBasemap={overlayFits(basemap, source)}
              canSave={!!map && canSaveArea(source) && source.origin !== "offline"}
              onChoose={() => settings.setBasemap(source.id)}
              onShowOnTop={() => setOverlays((list) => addOverlay(list, source.id))}
              onSave={() => void saving.start(source)}
              onRemove={() => setRemoving(source)}
            />
          ))}
        </div>
        {refused.map((map) => (
          <RefusedRow key={map.id} map={map} />
        ))}
        {savingProgress}
      </Stack>

      <Stack gap={2}>
        <SectionHeading>On top of it</SectionHeading>
        {settings.overlays.map((overlay, i) => {
          const source = sources.find((s) => s.id === overlay.id);
          return (
            source && (
              <OverlayRow
                key={overlay.id}
                overlay={overlay}
                source={source}
                isBasemap={source.id === basemap.id}
                fitsBasemap={overlayFits(basemap, source)}
                first={i === 0}
                last={i === settings.overlays.length - 1}
                onChange={(change) =>
                  setOverlays((list) =>
                    list.map((o) => (o.id === overlay.id ? { ...o, ...change } : o)),
                  )
                }
                onMove={(by) => setOverlays((list) => moveOverlay(list, overlay.id, by))}
                onRemove={() => setOverlays((list) => list.filter((o) => o.id !== overlay.id))}
              />
            )
          );
        })}
        <ToggleRow
          label="MGRS grid"
          hint="Drawn by BattleLog"
          checked={settings.mgrsGrid}
          onChange={() => settings.setMgrsGrid(!settings.mgrsGrid)}
        />
        <ToggleRow
          label="Tracks"
          hint="Where moving users and units went in the last 2 hours"
          checked={settings.showAllTracks}
          onChange={() => settings.setShowAllTracks(!settings.showAllTracks)}
        />
      </Stack>

      <Stack gap={6}>
        <SectionHeading>Brightness</SectionHeading>
        <BrightnessControl value={settings.brightness} onChange={settings.setBrightness} />
        <Text fz="xs" c="dimmed" px={6}>
          Dim darkens any map; Night also lowers colour.
        </Text>
      </Stack>

      <Stack gap={2}>
        <SectionHeading>BattleLog layers</SectionHeading>
        {eventLayers === null && (
          <Text fz="xs" c="dimmed" px={6}>
            Loading BattleLog layers…
          </Text>
        )}
        {eventLayers?.length === 0 && (
          <Text fz="xs" c="dimmed" px={6}>
            None yet: New layer puts the log's events with a position on the map.
          </Text>
        )}
        {eventLayers?.map((layer) => (
          <ToggleRow
            key={layer.eventId}
            label={
              <Group gap={6} wrap="nowrap" component="span">
                <ColorSwatch size={9} color={`var(--mantine-color-${layer.definition.color}-5)`} />
                <span>{layer.definition.name || "(unnamed)"}</span>
              </Group>
            }
            hint="A BattleLog layer, shared with everyone"
            warning={
              truncated.has(layer.eventId) && shown.has(layer.eventId)
                ? "Too many events: only the newest are shown"
                : undefined
            }
            checked={shown.has(layer.eventId)}
            onChange={() => settings.toggleEventLayer(layer.eventId)}
          >
            <ActionIcon
              variant="subtle"
              color="gray"
              size="sm"
              aria-label={`Edit layer ${layer.definition.name}`}
              onClick={() => setEditing({ layer })}
            >
              <IconPencil size={16} />
            </ActionIcon>
          </ToggleRow>
        ))}
      </Stack>
      <PanelFooter>
        <Button
          size="xs"
          variant="default"
          leftSection={<IconPlus size={14} />}
          onClick={() => setAddingMap(true)}
        >
          Add map…
        </Button>
        <Button
          size="xs"
          variant="default"
          leftSection={<IconPlus size={14} />}
          title="A layer puts the log's events with a position on the map, e.g. every drone sighting of the last 24 hours"
          onClick={() => setEditing({})}
        >
          New layer
        </Button>
      </PanelFooter>
    </Stack>
  );

  const offlineTab = (
    <Stack gap={2}>
      <SectionHeading>Maps in this browser</SectionHeading>
      {offline.length === 0 && !saving.progress && (
        <Placeholder
          title="No offline maps"
          detail="Add a map file (.pmtiles) with Add map, or keep what's on screen with ⋯ → Save this area offline on a background map. Maps you view are also kept for a while."
        />
      )}
      {offline.map((source) => (
        <Group key={source.id} className="tak-row" gap={6} wrap="nowrap">
          <Text fz="sm" truncate style={{ flex: 1, minWidth: 0 }}>
            {source.label}
          </Text>
          <ActionIcon
            variant="subtle"
            color="gray"
            size="sm"
            aria-label={`Remove ${source.label}`}
            onClick={() => setRemoving(source)}
          >
            <IconTrash size={16} />
          </ActionIcon>
        </Group>
      ))}
      {savingProgress}
      <PanelFooter>
        <Button
          size="xs"
          variant="default"
          leftSection={<IconPlus size={14} />}
          onClick={() => setAddingMap(true)}
        >
          Add map…
        </Button>
      </PanelFooter>
    </Stack>
  );

  return (
    <Stack gap="xs" h="100%">
      <PanelActions>
        <PanelMenu>
          <Menu.Item
            leftSection={<IconUpload size={14} />}
            title="An ATAK data package (.zip): maps, icon sets, map items"
            onClick={packageDialog.open}
          >
            Import package…
          </Menu.Item>
        </PanelMenu>
      </PanelActions>
      <Tabs value={tab} onChange={(t) => t && setTab(t as Tab)} className="tak-maps-tabs">
        <Tabs.List>
          <Tabs.Tab value="maps">Maps</Tabs.Tab>
          <Tabs.Tab value="offline">Offline</Tabs.Tab>
          <Tabs.Tab value="favourites" leftSection={<IconStar size={14} />}>
            Favourites
          </Tabs.Tab>
        </Tabs.List>
      </Tabs>
      <ScrollArea style={{ flex: 1 }} offsetScrollbars="present">
        {tab === "maps" && mapsTab}
        {tab === "offline" && offlineTab}
        {tab === "favourites" && (
          <SavedViews settings={settings} sources={sources} map={map} basemap={basemap} />
        )}
      </ScrollArea>
      {editing && (
        <LayerDialog
          layer={editing.layer}
          onClose={() => setEditing(undefined)}
          onSaved={(eventId) => {
            if (!editing.layer && eventId && !shown.has(eventId))
              settings.toggleEventLayer(eventId);
          }}
        />
      )}
      <AddMapDialog
        settings={settings}
        basemap={basemap}
        opened={addingMap}
        onClose={() => setAddingMap(false)}
        onPackage={() => {
          setAddingMap(false);
          packageDialog.open();
        }}
      />
      <ImportPackageDialog summary={imported} onClose={() => setImported(undefined)} />
      <ConfirmDialog
        opened={!!removing}
        onClose={() => setRemoving(undefined)}
        title={`Remove ${removing?.label}?`}
        confirmLabel="Remove"
        onConfirm={() => removing && remove(removing)}
      >
        {removing?.origin === "offline"
          ? "Its copy in this browser is deleted; getting it back needs the file again."
          : "It leaves this browser's list of maps; add it again with its address."}
      </ConfirmDialog>
    </Stack>
  );
};

/** A map TAK gave that can't be drawn, kept in the list so its absence isn't a mystery. */
const RefusedRow = ({ map }: { map: RefusedMap }) => (
  <Group className="tak-row" gap={6} wrap="nowrap" data-faded>
    <Stack gap={0} style={{ flex: 1, minWidth: 0 }}>
      <Text fz="sm" truncate>
        {map.label}
      </Text>
      <Text fz="xs" c="warning.4">
        Can't be shown: {map.reason}
      </Text>
    </Stack>
    <Text fz="xs" c="dimmed">
      {ORIGIN_NOTE.tak}
    </Text>
  </Group>
);

const MapRow = ({
  source,
  isBasemap,
  onTop,
  fitsBasemap,
  canSave,
  onChoose,
  onShowOnTop,
  onSave,
  onRemove,
}: {
  source: MapSource;
  isBasemap: boolean;
  /** Already in the overlays. */
  onTop: boolean;
  /** Cut in the background map's projection, so it can be drawn over it. */
  fitsBasemap: boolean;
  canSave: boolean;
  onChoose: () => void;
  onShowOnTop: () => void;
  onSave: () => void;
  onRemove: () => void;
}) => {
  const removable = source.origin === "custom" || source.origin === "offline";
  const note = ORIGIN_NOTE[source.origin];
  const blocked = blockedAsHttp(source.spec.tiles);
  return (
    <Group className="tak-row" gap={6} wrap="nowrap" data-selected={isBasemap || undefined}>
      <UnstyledButton
        role="radio"
        aria-checked={isBasemap}
        title={
          blocked
            ? "This map is served over http, which browsers block on an https page. It works once its server offers https."
            : undefined
        }
        onClick={onChoose}
        style={{ flex: 1, minWidth: 0 }}
      >
        <Group gap={6} wrap="nowrap">
          <Stack gap={0} style={{ flex: 1, minWidth: 0 }}>
            <Text fz="sm" truncate>
              {source.label}
            </Text>
            {blocked && (
              <Text fz="xs" c="warning.4">
                http only: blank on this page
              </Text>
            )}
          </Stack>
          {note && (
            <Text fz="xs" c="dimmed">
              {note}
            </Text>
          )}
          {isBasemap && <IconCheck size={14} />}
        </Group>
      </UnstyledButton>
      <Menu position="bottom-end" withinPortal>
        <Menu.Target>
          <ActionIcon
            variant="subtle"
            color="gray"
            size="sm"
            aria-label={`More for ${source.label}`}
          >
            <IconDots size={16} />
          </ActionIcon>
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Item
            leftSection={<IconStack2 size={14} />}
            disabled={isBasemap || onTop || !fitsBasemap}
            title={
              isBasemap
                ? "It's the background map"
                : onTop
                  ? "It's already on top"
                  : fitsBasemap
                    ? "Drawn see-through over the background"
                    : NOT_OVER_THIS_BACKGROUND
            }
            onClick={onShowOnTop}
          >
            Show on top of the background
          </Menu.Item>
          {canSave && (
            <Menu.Item
              leftSection={<IconDownload size={14} />}
              title="Maps you view stay in this browser; this keeps what's on screen, a few zoom levels deeper, for use offline"
              onClick={onSave}
            >
              Save this area offline
            </Menu.Item>
          )}
          {removable && (
            <>
              <Menu.Divider />
              <Menu.Item color="danger" leftSection={<IconTrash size={14} />} onClick={onRemove}>
                Remove map
              </Menu.Item>
            </>
          )}
        </Menu.Dropdown>
      </Menu>
    </Group>
  );
};

/** One map over the background: on or off, how see-through, and where in the stack. */
const OverlayRow = ({
  overlay,
  source,
  isBasemap,
  fitsBasemap,
  first,
  last,
  onChange,
  onMove,
  onRemove,
}: {
  overlay: MapOverlay;
  source: MapSource;
  isBasemap: boolean;
  fitsBasemap: boolean;
  first: boolean;
  last: boolean;
  onChange: (change: Partial<MapOverlay>) => void;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
}) => {
  const drawable = fitsBasemap && !isBasemap;
  const percent = `${Math.round(overlay.opacity * 100)} %`;
  return (
    <>
      <ToggleRow
        label={source.label}
        hint={
          drawable
            ? undefined
            : isBasemap
              ? "It's the background map now"
              : NOT_OVER_THIS_BACKGROUND
        }
        warning={
          drawable
            ? undefined
            : isBasemap
              ? "Is the background map now"
              : "Other projection: not over this background"
        }
        checked={overlay.on && drawable}
        disabled={!drawable}
        onChange={() => onChange({ on: !overlay.on })}
      >
        {overlay.on && drawable && (
          <Text fz="xs" c="dimmed">
            {percent}
          </Text>
        )}
        <Menu position="bottom-end" withinPortal>
          <Menu.Target>
            <ActionIcon
              variant="subtle"
              color="gray"
              size="sm"
              aria-label={`More for overlay ${source.label}`}
            >
              <IconDots size={16} />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Item
              leftSection={<IconArrowUp size={14} />}
              disabled={first}
              onClick={() => onMove(-1)}
            >
              Move up
            </Menu.Item>
            <Menu.Item
              leftSection={<IconArrowDown size={14} />}
              disabled={last}
              onClick={() => onMove(1)}
            >
              Move down
            </Menu.Item>
            <Menu.Divider />
            <Menu.Item leftSection={<IconX size={14} />} onClick={onRemove}>
              Take off the map
            </Menu.Item>
          </Menu.Dropdown>
        </Menu>
      </ToggleRow>
      {overlay.on && drawable && (
        <Box pl={12} pr={36} py={6}>
          <Slider
            size="sm"
            min={0.1}
            max={1}
            step={0.05}
            value={overlay.opacity}
            onChange={(opacity) => onChange({ opacity })}
            label={(v) => `${Math.round(v * 100)} %`}
            aria-label={`${source.label} opacity`}
          />
        </Box>
      )}
    </>
  );
};
