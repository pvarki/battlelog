import { ActionIcon, Alert, Button, Group, Menu, Progress, Stack, Text } from "@mantine/core";
import {
  IconDots,
  IconDownload,
  IconFocusCentered,
  IconInfoCircle,
  IconPlus,
  IconTrash,
  IconX,
} from "@tabler/icons-react";
import { LngLatBounds, type Map as MapLibreMap } from "maplibre-gl";
import { useState } from "react";
import { ConfirmDialog } from "../../components/ConfirmDialog.tsx";
import { Placeholder } from "../../components/Placeholder.tsx";
import { SectionHeading } from "../../components/SectionHeading.tsx";
import type { MapSource } from "../map/basemaps.ts";
import { formatBytes, formatCount } from "../map/offline-area.ts";
import { PanelFooter } from "../panel.tsx";
import {
  type AreaProgress,
  deleteArea,
  type SavedArea,
  startAreaSelection,
  thumbnailOf,
  useOfflineAreas,
  useStorageEstimate,
} from "./save-area.ts";

type Props = {
  /** Map files (.pmtiles) kept in this browser. */
  files: MapSource[];
  map?: MapLibreMap;
  onAddMap: () => void;
  onRemoveFile: (source: MapSource) => void;
};

/** ATAK's Mobile tab: downloaded areas, map files and what the browser still allows. */
export const OfflineTab = ({ files, map, onAddMap, onRemoveFile }: Props) => {
  const { areas, downloads } = useOfflineAreas();
  const storage = useStorageEstimate();
  const [deleting, setDeleting] = useState<SavedArea>();

  const showOnMap = (area: SavedArea) => {
    const bounds = new LngLatBounds();
    for (const corner of area.area) bounds.extend(corner);
    map?.fitBounds(bounds, { padding: 40 });
  };

  return (
    <Stack gap="md">
      <Stack gap={2}>
        <SectionHeading>Downloaded areas</SectionHeading>
        {areas.length === 0 && (
          <Placeholder
            title="No downloaded areas"
            detail="Download area keeps a rectangle or lasso of a map, to the detail you choose, for when the network is gone. Maps you view are also kept for a while."
          />
        )}
        {areas.map((area) => (
          <AreaRow
            key={area.id}
            area={area}
            progress={downloads.get(area.id)}
            onShow={map ? () => showOnMap(area) : undefined}
            onDelete={() => setDeleting(area)}
          />
        ))}
      </Stack>

      {files.length > 0 && (
        <Stack gap={2}>
          <SectionHeading>Map files</SectionHeading>
          {files.map((source) => (
            <Group key={source.id} className="tak-row" gap={6} wrap="nowrap">
              <Text fz="sm" truncate style={{ flex: 1, minWidth: 0 }}>
                {source.label}
              </Text>
              <ActionIcon
                variant="subtle"
                color="gray"
                size="sm"
                aria-label={`Remove ${source.label}`}
                onClick={() => onRemoveFile(source)}
              >
                <IconTrash size={16} />
              </ActionIcon>
            </Group>
          ))}
        </Stack>
      )}

      <Stack gap={6}>
        <SectionHeading>Storage in this browser</SectionHeading>
        {storage ? (
          <Stack gap={4} px={6}>
            <Progress size="sm" value={(storage.usage / storage.quota) * 100} />
            <Text fz="xs" c="dimmed">
              {formatBytes(storage.usage)} used of about {formatBytes(storage.quota)} allowed
            </Text>
          </Stack>
        ) : (
          <Text fz="xs" c="dimmed" px={6}>
            This browser doesn't say how much it allows.
          </Text>
        )}
        <Alert variant="outline" color="accent" icon={<IconInfoCircle size={16} />} mx={6} p="xs">
          <Text fz="xs">
            Offline maps are kept for this browser only. Clear content in Settings removes them if
            you ask it to.
          </Text>
        </Alert>
      </Stack>

      <PanelFooter>
        <Button
          size="xs"
          variant="default"
          leftSection={<IconDownload size={14} />}
          disabled={!map}
          onClick={() => startAreaSelection()}
        >
          Download area
        </Button>
        <Button size="xs" variant="default" leftSection={<IconPlus size={14} />} onClick={onAddMap}>
          Add map file…
        </Button>
      </PanelFooter>

      <ConfirmDialog
        opened={!!deleting}
        onClose={() => setDeleting(undefined)}
        title={`Delete ${deleting?.name}?`}
        confirmLabel="Delete"
        onConfirm={() => deleting && void deleteArea(deleting.id)}
      >
        Its tiles leave this browser, except those another downloaded area also covers.
      </ConfirmDialog>
    </Stack>
  );
};

const describe = (area: SavedArea, progress: AreaProgress | undefined) => {
  const zoom = `zoom ${area.fromZoom}–${area.toZoom}`;
  if (progress)
    return `${area.sourceLabel} · ${zoom} · downloading ${Math.floor((progress.done / progress.total) * 100)}\u00a0%`;
  if (!area.finished) return `${area.sourceLabel} · ${zoom} · stopped before the end`;
  const failed = area.failed ? ` · ${formatCount(area.failed)} failed` : "";
  return `${area.sourceLabel} · ${zoom} · ${formatCount(area.tiles)} tiles · ${formatBytes(area.bytes)}${failed}`;
};

const AreaRow = ({
  area,
  progress,
  onShow,
  onDelete,
}: {
  area: SavedArea;
  progress?: AreaProgress;
  onShow?: () => void;
  onDelete: () => void;
}) => {
  const thumbnail = thumbnailOf(area);
  return (
    <Stack gap={4} className="tak-row tak-offline-area">
      <Group gap={8} wrap="nowrap">
        {thumbnail ? <img className="tak-offline-thumb" src={thumbnail} alt="" /> : null}
        <Stack gap={0} style={{ flex: 1, minWidth: 0 }}>
          <Text fz="sm" truncate>
            {area.name}
          </Text>
          <Text fz="xs" c={!progress && (!area.finished || area.failed) ? "warning.4" : "dimmed"}>
            {describe(area, progress)}
          </Text>
        </Stack>
        {progress ? (
          <ActionIcon
            variant="subtle"
            color="gray"
            size="sm"
            aria-label={`Stop downloading ${area.name}`}
            onClick={() => void deleteArea(area.id)}
          >
            <IconX size={16} />
          </ActionIcon>
        ) : (
          <Menu position="bottom-end" withinPortal>
            <Menu.Target>
              <ActionIcon
                variant="subtle"
                color="gray"
                size="sm"
                aria-label={`More for ${area.name}`}
              >
                <IconDots size={16} />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Item
                leftSection={<IconFocusCentered size={14} />}
                disabled={!onShow}
                onClick={onShow}
              >
                Show on map
              </Menu.Item>
              <Menu.Divider />
              <Menu.Item color="danger" leftSection={<IconTrash size={14} />} onClick={onDelete}>
                Delete
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
        )}
      </Group>
      {progress && <Progress size="xs" value={(progress.done / progress.total) * 100} />}
    </Stack>
  );
};
