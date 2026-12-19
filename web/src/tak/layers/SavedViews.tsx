import {
  ActionIcon,
  Button,
  Group,
  Menu,
  Stack,
  Text,
  TextInput,
  UnstyledButton,
} from "@mantine/core";
import { IconBookmark, IconDots, IconPencil, IconTrash } from "@tabler/icons-react";
import type { Map as MapLibreMap } from "maplibre-gl";
import { useState } from "react";
import { ConfirmDialog } from "../../components/ConfirmDialog.tsx";
import { Placeholder } from "../../components/Placeholder.tsx";
import { SectionHeading } from "../../components/SectionHeading.tsx";
import type { MapSource } from "../map/basemaps.ts";
import { PanelFooter } from "../panel.tsx";
import type { MapSettings } from "../settings.ts";
import { describeView, goToView, nextViewName, type SavedView, viewOf } from "./saved-views.ts";

/** ATAK's Favs tab: saved places with their zoom and map, one click away. */
export const SavedViews = ({
  settings,
  sources,
  map,
  basemap,
}: {
  settings: MapSettings;
  sources: MapSource[];
  map?: MapLibreMap;
  basemap: MapSource;
}) => {
  const views = settings.savedViews;
  const [naming, setNaming] = useState<{ id?: string; name: string }>();
  const [deleting, setDeleting] = useState<SavedView>();

  const finishNaming = () => {
    const name = naming?.name.trim();
    if (!naming || !name) return setNaming(undefined);
    const { id } = naming;
    if (id) settings.setSavedViews(views.map((v) => (v.id === id ? { ...v, name } : v)));
    else if (map)
      settings.setSavedViews([...views, viewOf(map, name, basemap.id, settings.terrain)]);
    setNaming(undefined);
  };
  const nameInput = (
    <TextInput
      size="xs"
      aria-label="View name"
      data-autofocus
      autoFocus
      value={naming?.name ?? ""}
      onChange={(e) => {
        const name = e.currentTarget.value;
        setNaming((n) => n && { ...n, name });
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") finishNaming();
        if (e.key === "Escape") setNaming(undefined);
      }}
      onBlur={finishNaming}
    />
  );

  return (
    <Stack gap={2}>
      <SectionHeading>Saved views</SectionHeading>
      {views.length === 0 && !naming && (
        <Placeholder
          title="No saved views"
          detail="A saved view keeps the place, zoom, bearing and background map, to come back to with one click."
        />
      )}
      {views.map((view) =>
        naming?.id === view.id ? (
          <div key={view.id} className="tak-row">
            {nameInput}
          </div>
        ) : (
          <ViewRow
            key={view.id}
            view={view}
            detail={describeView(view, sources, settings.coordFormat)}
            onGo={() =>
              map && goToView(map, view, sources, settings.setBasemap, settings.setTerrain)
            }
            onRename={() => setNaming({ id: view.id, name: view.name })}
            onDelete={() => setDeleting(view)}
          />
        ),
      )}
      {naming && !naming.id && <div className="tak-row">{nameInput}</div>}
      <ConfirmDialog
        opened={!!deleting}
        onClose={() => setDeleting(undefined)}
        title={`Delete ${deleting?.name}?`}
        confirmLabel="Delete"
        onConfirm={() => settings.setSavedViews(views.filter((v) => v.id !== deleting?.id))}
      >
        The saved view leaves this browser; the map and its items stay as they are.
      </ConfirmDialog>
      <PanelFooter>
        <Button
          size="xs"
          variant="default"
          disabled={!map}
          leftSection={<IconBookmark size={14} />}
          onClick={() => setNaming({ name: nextViewName(views) })}
        >
          Save this view
        </Button>
      </PanelFooter>
    </Stack>
  );
};

const ViewRow = ({
  view,
  detail,
  onGo,
  onRename,
  onDelete,
}: {
  view: SavedView;
  detail: string;
  onGo: () => void;
  onRename: () => void;
  onDelete: () => void;
}) => (
  <Group className="tak-row" gap={6} wrap="nowrap">
    <UnstyledButton onClick={onGo} style={{ flex: 1, minWidth: 0 }} title="Go to this view">
      <Text fz="sm" truncate>
        {view.name}
      </Text>
      <Text fz="xs" c="dimmed" truncate>
        {detail}
      </Text>
    </UnstyledButton>
    <Menu position="bottom-end" withinPortal>
      <Menu.Target>
        <ActionIcon variant="subtle" color="gray" size="sm" aria-label={`More for ${view.name}`}>
          <IconDots size={16} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Item leftSection={<IconPencil size={14} />} onClick={onRename}>
          Rename
        </Menu.Item>
        <Menu.Divider />
        <Menu.Item color="danger" leftSection={<IconTrash size={14} />} onClick={onDelete}>
          Delete
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  </Group>
);
