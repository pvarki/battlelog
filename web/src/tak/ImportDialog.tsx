import {
  Button,
  FileButton,
  Group,
  Loader,
  Modal,
  Stack,
  Text,
  UnstyledButton,
} from "@mantine/core";
import { IconAlertTriangle, IconCircleCheck, IconUpload } from "@tabler/icons-react";
import { useState } from "react";
import { ConfirmDialog } from "../components/ConfirmDialog.tsx";
import { applySettings, readSettingsFile } from "../settings-file.ts";
import { mergeSources } from "./datapackage-import.ts";
import type { Sender } from "./identity.ts";
import { type ImportJob, importJobs } from "./import-files.ts";
import {
  importPackage,
  ImportPackageDialog,
  type PackageSummary,
} from "./layers/ImportPackageDialog.tsx";
import type { MapSource } from "./map/basemaps.ts";
import { parseAtakMapSource } from "./map/custom-sources.ts";
import { importIconsets } from "./map/iconsets.ts";
import { addOfflineMap } from "./map/offline-maps.ts";
import { importPlan } from "./plans/plans.ts";
import type { MapSettings } from "./settings.ts";

type Props = {
  opened: boolean;
  onClose: () => void;
  settings: MapSettings;
  sources: MapSource[];
  sender: Sender;
  onOpenPlan: (id: string) => void;
};

type Outcome =
  | { state: "working" }
  | { state: "done"; note: string; plan?: string; pkg?: PackageSummary; settings?: Settings }
  | { state: "failed"; note: string };
type Settings = Record<string, string>;
type Row = { id: number; name: string; outcome: Outcome };

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

const packageNote = (s: PackageSummary) =>
  [
    s.sources.length && plural(s.sources.length, "map"),
    s.iconsets.length && plural(s.iconsets.length, "icon set"),
    s.plan && `plan ${s.plan.name} (${plural(s.plan.items, "item")})`,
    s.basemap && `background ${s.basemap}`,
    s.skipped.length && `${s.skipped.length} left out`,
  ]
    .filter(Boolean)
    .join(", ") || "Nothing BattleLog imports";

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** One door for every file: each goes where ATAK's Import Manager would send it, with its own result. */
export const ImportDialog = ({ opened, onClose, settings, sources, sender, onOpenPlan }: Props) => {
  const [rows, setRows] = useState<Row[]>([]);
  const [details, setDetails] = useState<PackageSummary>();
  const [restoring, setRestoring] = useState<Settings>();

  const run = async ({ files, target }: ImportJob): Promise<Outcome> => {
    const [file] = files as [File];
    switch (target.kind) {
      case "unsupported":
        return { state: "failed", note: target.why };
      case "package": {
        const pkg = await importPackage(file, settings, sources);
        return { state: "done", note: `Data package: ${packageNote(pkg)}`, pkg };
      }
      case "iconset": {
        const sets = await importIconsets(file);
        return {
          state: "done",
          note: sets.map((s) => `Icon set ${s.name}: ${plural(s.icons.length, "icon")}`).join("; "),
        };
      }
      case "map": {
        if (/\.pmtiles$/i.test(file.name)) {
          const { source, kept } = await addOfflineMap(file);
          return {
            state: "done",
            note: kept
              ? `Offline map ${source.label}, in Maps`
              : `Offline map ${source.label}, shown until you reload`,
          };
        }
        const source = parseAtakMapSource(await file.text(), `custom:${crypto.randomUUID()}`);
        const { list, added } = mergeSources(settings.customSources, [source]);
        settings.setCustomSources(list);
        return {
          state: "done",
          note: `Map ${source.label}, in Maps${added.length ? "" : " (replaced the one of that name)"}`,
        };
      }
      case "json": {
        const text = await file.text();
        try {
          const read = readSettingsFile(text);
          return {
            state: "done",
            note: `Settings file: ${plural(Object.keys(read).length, "setting")}, not applied yet`,
            settings: read,
          };
        } catch {
          // Not a settings file: GeoJSON, which importPlan reads or explains.
        }
        const plan = await importPlan(files, sender);
        return {
          state: "done",
          note: `Plan ${plan.name}: ${plural(plan.entries.length, "item")}`,
          plan: plan.id,
        };
      }
      case "plan": {
        const plan = await importPlan(files, sender);
        return {
          state: "done",
          note: `Plan ${plan.name}: ${plural(plan.entries.length, "item")}`,
          plan: plan.id,
        };
      }
    }
  };

  const importFiles = async (files: File[]) => {
    if (files.length === 0) return;
    const jobs = await importJobs(files);
    const first = Date.now();
    const added = jobs.map((job, i) => ({
      id: first + i,
      name: job.name,
      outcome: { state: "working" } as Outcome,
    }));
    setRows((list) => [...added, ...list]);
    for (const [i, job] of jobs.entries()) {
      const outcome = await run(job).catch((err: unknown): Outcome => ({
        state: "failed",
        note: errorText(err),
      }));
      const id = added[i]?.id;
      setRows((list) => list.map((row) => (row.id === id ? { ...row, outcome } : row)));
    }
  };

  const close = () => {
    setRows([]);
    onClose();
  };

  return (
    <>
      <Modal opened={opened} onClose={close} title="Import">
        <Stack gap="md">
          <FileButton multiple onChange={(files) => void importFiles(files)}>
            {(p) => (
              <UnstyledButton
                {...p}
                className="tak-map-drop"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  void importFiles(Array.from(e.dataTransfer.files));
                }}
              >
                <IconUpload size={16} />
                <Text fz="sm" fw={600}>
                  Drop files here or choose
                </Text>
                <Text fz="xs" c="dimmed">
                  Data packages · KML, KMZ, GPX, GeoJSON, shapefile · map files · icon sets ·
                  settings
                </Text>
              </UnstyledButton>
            )}
          </FileButton>
          {rows.length > 0 && (
            <Stack gap={2} className="tak-import-results">
              {rows.map(({ id, name, outcome }) => (
                <Group key={id} className="tak-row" gap="sm" wrap="nowrap" align="flex-start">
                  {outcome.state === "working" ? (
                    <Loader size={16} aria-label="Importing" />
                  ) : outcome.state === "done" ? (
                    <IconCircleCheck
                      size={16}
                      color="var(--mantine-color-success-5)"
                      aria-label="Imported"
                    />
                  ) : (
                    <IconAlertTriangle
                      size={16}
                      color="var(--mantine-color-warning-5)"
                      aria-label="Not imported"
                    />
                  )}
                  <Stack gap={0} style={{ flex: 1, minWidth: 0 }}>
                    <Text fz="sm" truncate>
                      {name}
                    </Text>
                    <Text fz="xs" c={outcome.state === "failed" ? "warning.4" : "dimmed"}>
                      {outcome.state === "working" ? "Importing…" : outcome.note}
                    </Text>
                  </Stack>
                  {outcome.state === "done" && outcome.plan && (
                    <Button
                      size="compact-xs"
                      variant="default"
                      onClick={() => {
                        onOpenPlan(outcome.plan as string);
                        close();
                      }}
                    >
                      Open plan
                    </Button>
                  )}
                  {outcome.state === "done" && outcome.pkg && (
                    <Button
                      size="compact-xs"
                      variant="default"
                      onClick={() => setDetails(outcome.pkg)}
                    >
                      Details
                    </Button>
                  )}
                  {outcome.state === "done" && outcome.settings && (
                    <Button
                      size="compact-xs"
                      variant="default"
                      onClick={() => setRestoring(outcome.settings)}
                    >
                      Apply…
                    </Button>
                  )}
                </Group>
              ))}
            </Stack>
          )}
          <Group justify="flex-end">
            <Button size="xs" variant="default" onClick={close}>
              Done
            </Button>
          </Group>
        </Stack>
      </Modal>
      <ImportPackageDialog summary={details} onClose={() => setDetails(undefined)} />
      <RestoreSettings settings={restoring} onClose={() => setRestoring(undefined)} />
    </>
  );
};

/** ATAK asks before a preference file replaces the current settings; so does this. */
export const RestoreSettings = ({
  settings,
  onClose,
}: {
  settings: Settings | undefined;
  onClose: () => void;
}) => (
  <ConfirmDialog
    opened={!!settings}
    onClose={onClose}
    title="Apply these settings?"
    confirmLabel="Apply and reload"
    onConfirm={() => {
      if (settings) applySettings(localStorage, settings);
      location.reload();
    }}
  >
    The file's {Object.keys(settings ?? {}).length} settings replace this browser's, and the page
    reloads to use them.
  </ConfirmDialog>
);
