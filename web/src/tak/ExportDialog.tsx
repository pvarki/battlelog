import { Button, Chip, Group, Modal, SegmentedControl, Select, Stack, Text } from "@mantine/core";
import { useFileDialog } from "@mantine/hooks";
import { notifications } from "@mantine/notifications";
import { IconDownload, IconUpload } from "@tabler/icons-react";
import type { Map as MapLibreMap } from "maplibre-gl";
import { useState } from "react";
import { SectionHeading } from "../components/SectionHeading.tsx";
import { readSettingsFile, settingsFile } from "../settings-file.ts";
import type { TakItem } from "./cot.ts";
import { download } from "./download.ts";
import { selectionPackage } from "./drawing/selection-actions.ts";
import { RestoreSettings } from "./ImportDialog.tsx";
import { inBounds } from "./items/item-filters.ts";
import { useMapView } from "./map/camera.ts";
import { csvBlob, gpxBlob, kmlBlob, kmzBlob } from "./plans/overlay-files.ts";
import { exportPlan, type Plan, safeZipName } from "./plans/plans.ts";

type What = "selection" | "view" | "feed" | "plan";

/** ATAK's export formats (Mission Package, KML, KMZ, GPX), and CSV for a spreadsheet. */
const FORMATS = {
  package: {
    label: "Package",
    ext: "zip",
    hint: "A data package keeps symbols, styles and remarks; opens in ATAK, WinTAK and iTAK.",
  },
  kml: {
    label: "KML",
    ext: "kml",
    hint: "Google Earth, QGIS and ATAK; names, colours and remarks.",
  },
  kmz: { label: "KMZ", ext: "kmz", hint: "KML zipped, as Google Earth saves it." },
  gpx: {
    label: "GPX",
    ext: "gpx",
    hint: "GPS devices: markers as waypoints, routes as routes, shapes as tracks.",
  },
  csv: {
    label: "CSV",
    ext: "csv",
    hint: "A spreadsheet row per item: name, type, position and remarks.",
  },
} as const;
type Format = keyof typeof FORMATS;

const blobOf = (format: Format, name: string, items: TakItem[], plan?: Plan): Blob => {
  if (format === "package") return plan ? exportPlan(plan) : selectionPackage(items, name);
  if (format === "kml") return kmlBlob(name, items);
  if (format === "kmz") return kmzBlob(name, items);
  if (format === "gpx") return gpxBlob(name, items);
  return csvBlob(items);
};

type Props = {
  onClose: () => void;
  items: TakItem[];
  /** The lasso's group, empty when nothing is selected. */
  selection: TakItem[];
  /** Item uids per loaded Data Sync feed. */
  feeds: ReadonlyMap<string, ReadonlySet<string>>;
  plans: Plan[];
  draftsOf: (plan: Plan) => TakItem[];
  map: MapLibreMap | undefined;
};

/** Export by what (a selection, the view, a feed, a plan) and as what, with the settings backup. */
export const ExportDialog = ({ onClose, items, selection, feeds, plans, draftsOf, map }: Props) => {
  const view = useMapView(map);
  const [what, setWhat] = useState<What>(selection.length ? "selection" : "view");
  const [feed, setFeed] = useState<string | null>(null);
  const [planId, setPlanId] = useState<string | null>(null);
  const [format, setFormat] = useState<Format>("package");
  const [restoring, setRestoring] = useState<Record<string, string>>();
  const restoreDialog = useFileDialog({
    accept: ".json,application/json",
    multiple: false,
    resetOnOpen: true,
    onChange: (files) => {
      files?.[0]
        ?.text()
        .then((text) => setRestoring(readSettingsFile(text)))
        .catch((err: unknown) =>
          notifications.show({
            color: "danger",
            title: "Couldn't restore",
            message: err instanceof Error ? err.message : String(err),
          }),
        );
    },
  });

  const feedNames = [...feeds.keys()].sort();
  const plan = plans.find((p) => p.id === planId);
  const feedUids = feed ? feeds.get(feed) : undefined;
  const chosen: { name: string; items: TakItem[] } =
    what === "selection"
      ? { name: "Selection", items: selection }
      : what === "view"
        ? {
            name: "Map view",
            items: view ? items.filter((i) => inBounds(i, view.bounds)) : [],
          }
        : what === "feed"
          ? { name: feed ?? "", items: feedUids ? items.filter((i) => feedUids.has(i.uid)) : [] }
          : { name: plan?.name ?? "", items: plan ? draftsOf(plan) : [] };
  const count = chosen.items.length;

  const exportNow = () => {
    const blob = blobOf(format, chosen.name, chosen.items, what === "plan" ? plan : undefined);
    download(blob, `${safeZipName(chosen.name)}.${FORMATS[format].ext}`);
    onClose();
  };

  return (
    <Modal opened onClose={onClose} title="Export and backup">
      <Stack gap="md">
        <Stack gap={6}>
          <SectionHeading>What</SectionHeading>
          <Chip.Group value={what} onChange={(v) => setWhat(v as What)}>
            <Group gap={6}>
              <Chip size="xs" value="selection" disabled={selection.length === 0}>
                Selected items{selection.length ? ` ${selection.length}` : ""}
              </Chip>
              <Chip size="xs" value="view">
                Everything in view
              </Chip>
              <Chip size="xs" value="feed" disabled={feedNames.length === 0}>
                A feed…
              </Chip>
              <Chip size="xs" value="plan" disabled={plans.length === 0}>
                A plan…
              </Chip>
            </Group>
          </Chip.Group>
          {what === "feed" && (
            <Select
              size="xs"
              aria-label="Feed"
              placeholder="Choose a feed"
              data={feedNames}
              value={feed}
              onChange={setFeed}
              comboboxProps={{ withinPortal: true }}
            />
          )}
          {what === "plan" && (
            <Select
              size="xs"
              aria-label="Plan"
              placeholder="Choose a plan"
              data={plans.map((p) => ({ value: p.id, label: p.name }))}
              value={planId}
              onChange={setPlanId}
              comboboxProps={{ withinPortal: true }}
            />
          )}
        </Stack>
        <Stack gap={6}>
          <SectionHeading>As</SectionHeading>
          <SegmentedControl
            size="xs"
            fullWidth
            aria-label="Format"
            data={Object.entries(FORMATS).map(([value, { label }]) => ({ value, label }))}
            value={format}
            onChange={(v) => setFormat(v as Format)}
          />
          <Text fz="xs" c="dimmed">
            {FORMATS[format].hint}
          </Text>
        </Stack>
        <Group justify="flex-end">
          <Button
            size="xs"
            leftSection={<IconDownload size={14} />}
            disabled={count === 0}
            onClick={exportNow}
          >
            Export {count} item{count === 1 ? "" : "s"}
          </Button>
        </Group>
        <Stack gap={6}>
          <SectionHeading>Backup</SectionHeading>
          <Text fz="xs" c="dimmed">
            The settings file holds favourites, shortcuts, units, map sources and notification
            choices. No items, no sign-ins, no certificate.
          </Text>
          <Group gap="xs">
            <Button
              size="xs"
              variant="default"
              leftSection={<IconDownload size={14} />}
              onClick={() =>
                download(
                  new Blob([settingsFile(localStorage)], { type: "application/json" }),
                  "battlelog-settings.json",
                )
              }
            >
              Download settings file
            </Button>
            <Button
              size="xs"
              variant="default"
              leftSection={<IconUpload size={14} />}
              onClick={restoreDialog.open}
            >
              Restore…
            </Button>
          </Group>
        </Stack>
      </Stack>
      <RestoreSettings settings={restoring} onClose={() => setRestoring(undefined)} />
    </Modal>
  );
};
