import { Alert, Button, Group, Modal, Stack, Text } from "@mantine/core";
import { SectionHeading } from "../../components/SectionHeading.tsx";
import { mergeSources, readDataPackage } from "../datapackage-import.ts";
import type { MapSource } from "../map/basemaps.ts";
import { blockedAsHttp, type CustomSource } from "../map/custom-sources.ts";
import { type Iconset, storeIconsets } from "../map/iconsets.ts";
import { planFromEvents } from "../plans/plans.ts";
import type { MapSettings } from "../settings.ts";

export type PackageSummary = {
  name: string;
  sources: CustomSource[];
  terrain: string[];
  iconsets: Iconset[];
  plan?: { name: string; items: number };
  basemap?: string;
  skipped: { path: string; why: string }[];
};

/** Imports what a data package holds into this browser: maps, icon sets, a plan of its map items. */
export const importPackage = async (
  file: File,
  settings: MapSettings,
  sources: MapSource[],
): Promise<PackageSummary> => {
  const read = readDataPackage(new Uint8Array(await file.arrayBuffer()));
  const name = file.name.replace(/\.zip$/i, "");
  const { list, added } = mergeSources(settings.customSources, read.sources);
  if (added.length > 0) settings.setCustomSources(list);
  const dems = [...settings.dems];
  const terrain: string[] = [];
  for (const dem of read.dems) {
    if (dems.some((d) => d.label === dem.label)) {
      read.skipped.push({ path: dem.label, why: "Terrain with this name already exists" });
      continue;
    }
    dems.push(dem);
    terrain.push(dem.label);
  }
  if (terrain.length) settings.setDems(dems);
  if (read.iconsets.length > 0) await storeIconsets(read.iconsets);
  const plan = read.events.length > 0 ? planFromEvents(name, read.events) : undefined;
  const skipped = [...read.skipped];
  let basemap: string | undefined;
  if (read.basemap) {
    const selected = [...added, ...sources].find((s) => s.label === read.basemap);
    if (selected) {
      settings.setBasemap(selected.id);
      basemap = selected.label;
    } else skipped.push({ path: read.basemap, why: "Selected map isn't in this browser" });
  }
  return {
    name,
    sources: added,
    terrain,
    iconsets: read.iconsets,
    plan: plan && { name: plan.name, items: plan.entries.length },
    basemap,
    skipped,
  };
};

const Row = ({ label, note, warn }: { label: string; note?: string; warn?: boolean }) => (
  <Group gap="xs" wrap="nowrap" justify="space-between">
    <Text fz="sm" truncate>
      {label}
    </Text>
    {note && (
      <Text fz="xs" c={warn ? "warning.4" : "dimmed"} style={{ flexShrink: 0 }}>
        {note}
      </Text>
    )}
  </Group>
);

/** What a package import took and what it left out, with why. */
export const ImportPackageDialog = ({
  summary,
  onClose,
}: {
  summary?: PackageSummary;
  onClose: () => void;
}) => {
  const blocked = summary?.sources.filter((s) => blockedAsHttp(s.tiles)).length ?? 0;
  return (
    <Modal opened={!!summary} onClose={onClose} title={`Imported ${summary?.name ?? ""}`}>
      {summary && (
        <Stack gap="md">
          {summary.sources.length > 0 && (
            <Stack gap={4}>
              <SectionHeading>Maps added ({summary.sources.length})</SectionHeading>
              {blocked > 0 && (
                <Alert color="warning" variant="outline" p="xs">
                  <Text fz="xs">
                    {blocked === summary.sources.length ? "These maps use" : `${blocked} maps use`}{" "}
                    http and stay blank on this https page until their server offers https. The
                    addresses are kept as given.
                  </Text>
                </Alert>
              )}
              {summary.sources.map((s) => (
                <Row
                  key={s.id}
                  label={s.label}
                  note={blockedAsHttp(s.tiles) ? "http only: blank here" : undefined}
                  warn
                />
              ))}
            </Stack>
          )}
          {summary.terrain.map((label) => (
            <Row key={label} label={label} note="Added to Maps → Terrain" />
          ))}
          {summary.iconsets.length > 0 && (
            <Stack gap={4}>
              <SectionHeading>Icon sets ({summary.iconsets.length})</SectionHeading>
              {summary.iconsets.map((s) => (
                <Row key={s.uid} label={s.name} note={`${s.icons.length} icons`} />
              ))}
            </Stack>
          )}
          {(summary.plan || summary.basemap) && (
            <Stack gap={4}>
              <SectionHeading>Also</SectionHeading>
              {summary.plan && (
                <Row
                  label={`Plan ${summary.plan.name}`}
                  note={`${summary.plan.items} map items, in Plans`}
                />
              )}
              {summary.basemap && <Row label="Background map" note={summary.basemap} />}
            </Stack>
          )}
          {summary.skipped.length > 0 && (
            <Stack gap={4}>
              <SectionHeading>Skipped ({summary.skipped.length})</SectionHeading>
              {summary.skipped.map((s) => (
                <Row key={`${s.path}|${s.why}`} label={s.path} note={s.why} />
              ))}
            </Stack>
          )}
          <Group justify="flex-end">
            <Button size="xs" variant="default" data-autofocus onClick={onClose}>
              Done
            </Button>
          </Group>
        </Stack>
      )}
    </Modal>
  );
};
