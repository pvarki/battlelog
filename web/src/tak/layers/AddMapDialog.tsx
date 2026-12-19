import {
  Button,
  FileButton,
  Group,
  Modal,
  SegmentedControl,
  Stack,
  Text,
  TextInput,
  UnstyledButton,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconUpload } from "@tabler/icons-react";
import { useState } from "react";
import { type MapSource, projectionOf } from "../map/basemaps.ts";
import { type CustomSource, parseAtakMapSource, tileUrls } from "../map/custom-sources.ts";
import { addOverlay, validOverlays } from "../map/map-overlays.ts";
import { addOfflineMap } from "../map/offline-maps.ts";
import type { MapSettings } from "../settings.ts";

const failed = (title: string) => (err: unknown) =>
  notifications.show({
    color: "danger",
    title,
    message: err instanceof Error ? err.message : String(err),
  });

const newId = () => `custom:${crypto.randomUUID()}`;

type Kind = "file" | "address" | "package";
type Place = "background" | "top";

/** Map files read here, by what they hold. */
const MAP_FILES = ".pmtiles,.xml,application/xml,text/xml";

/** One Add map for every kind, as ATAK's Import Manager: a file, a tile address, or a data package. */
export const AddMapDialog = ({
  settings,
  basemap,
  opened,
  onClose,
  onPackage,
}: {
  settings: MapSettings;
  basemap: MapSource;
  opened: boolean;
  onClose: () => void;
  /** Opens the data package import, which takes the maps a package carries. */
  onPackage: () => void;
}) => {
  const [kind, setKind] = useState<Kind>("file");
  const [chosenPlace, setPlace] = useState<Place>("background");
  // Maps added here are Web Mercator, which can't be drawn over the TM35FIN maps.
  const canGoOnTop = projectionOf(basemap) === "mercator";
  const place = canGoOnTop ? chosenPlace : "background";
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string>();
  const [storing, setStoring] = useState(false);

  const show = (id: string) => {
    if (place === "top") settings.setOverlays((list) => addOverlay(validOverlays(list), id));
    else settings.setBasemap(id);
  };
  const add = (source: CustomSource) => {
    settings.setCustomSources((list) => [...list, source]);
    show(source.id);
    onClose();
  };

  const addUrl = () => {
    try {
      const tiles = tileUrls(url);
      const host = new URL(tiles.tiles[0]?.replace(/[{}]/g, "") ?? "").hostname;
      add({ id: newId(), label: name.trim() || host, minzoom: 0, maxzoom: 19, ...tiles });
      setName("");
      setUrl("");
      setError(undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const importAtak = (file: File) =>
    file
      .text()
      .then((xml) => add(parseAtakMapSource(xml, newId())))
      .catch(failed("Couldn't import map source"));

  const importOffline = (file: File) => {
    setStoring(true);
    addOfflineMap(file)
      .then(({ source, kept }) => {
        show(source.id);
        notifications.show(
          kept
            ? { color: "success", message: `Offline map ${source.label} added` }
            : {
                color: "warning",
                title: `${source.label} is shown until you reload`,
                message: "This browser can't keep map files, so add it again after a reload.",
                autoClose: false,
              },
        );
        onClose();
      }, failed("Couldn't add offline map"))
      .finally(() => setStoring(false));
  };

  const importFile = (file: File | null | undefined) => {
    if (!file) return;
    if (/\.pmtiles$/i.test(file.name)) importOffline(file);
    else if (/\.xml$/i.test(file.name)) void importAtak(file);
    else
      failed("Couldn't add map")(
        new Error(`${file.name} isn't a .pmtiles or ATAK map source (.xml) file.`),
      );
  };

  return (
    <Modal opened={opened} onClose={onClose} title="Add map">
      <Stack gap="md">
        <SegmentedControl
          fullWidth
          size="xs"
          value={kind}
          onChange={(k) => setKind(k as Kind)}
          data={[
            { value: "file", label: "File" },
            { value: "address", label: "Web address" },
            { value: "package", label: "From a package" },
          ]}
        />
        {kind === "file" && (
          <FileButton accept={MAP_FILES} onChange={importFile}>
            {(p) => (
              <UnstyledButton
                {...p}
                className="tak-map-drop"
                disabled={storing}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  importFile(e.dataTransfer.files[0]);
                }}
              >
                <IconUpload size={16} />
                <Text fz="sm" fw={600}>
                  {storing ? "Storing the map…" : "Drop a file or choose one"}
                </Text>
                <Text fz="xs" c="dimmed">
                  .pmtiles · ATAK map source .xml
                </Text>
              </UnstyledButton>
            )}
          </FileButton>
        )}
        {kind === "address" && (
          <Stack gap={6}>
            <TextInput
              size="xs"
              label="Tile address"
              placeholder="https://…/{z}/{x}/{y}.png"
              data-autofocus
              value={url}
              error={error}
              onChange={(e) => setUrl(e.currentTarget.value)}
              onKeyDown={(e) => e.key === "Enter" && addUrl()}
            />
            <TextInput
              size="xs"
              label="Name"
              placeholder="From the address"
              value={name}
              onChange={(e) => setName(e.currentTarget.value)}
              onKeyDown={(e) => e.key === "Enter" && addUrl()}
            />
          </Stack>
        )}
        {kind === "package" && (
          <Text fz="xs" c="dimmed">
            An ATAK data package (.zip) adds the maps it carries to this list, with its icon sets
            and map items.
          </Text>
        )}
        {kind !== "package" && (
          <SegmentedControl
            fullWidth
            size="xs"
            value={place}
            onChange={(p) => setPlace(p as Place)}
            data={[
              { value: "background", label: "Background map" },
              { value: "top", label: "On top", disabled: !canGoOnTop },
            ]}
          />
        )}
        {kind !== "package" && !canGoOnTop && (
          <Text fz="xs" c="dimmed">
            On top of {basemap.label} only maps in ETRS-TM35FIN fit; this one is added as a
            background map.
          </Text>
        )}
        <Text fz="xs" c="dimmed">
          {kind === "address"
            ? "XYZ or WMS tiles in Web Mercator. Your browser fetches them: the address must be reachable from this network."
            : kind === "file"
              ? "Offline maps are raster PMTiles files kept in this browser; convert MBTiles with pmtiles convert in.mbtiles out.pmtiles. ATAK map source files are read as they are."
              : "Maps in a package are read as ATAK wrote them."}
        </Text>
        <Group justify="flex-end" gap="xs">
          <Button size="xs" variant="default" onClick={onClose}>
            Cancel
          </Button>
          {kind === "address" && (
            <Button size="xs" disabled={!url.trim()} onClick={addUrl}>
              Add
            </Button>
          )}
          {kind === "package" && (
            <Button size="xs" leftSection={<IconUpload size={14} />} onClick={onPackage}>
              Choose a package…
            </Button>
          )}
        </Group>
      </Stack>
    </Modal>
  );
};
