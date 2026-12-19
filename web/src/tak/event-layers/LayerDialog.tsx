import {
  Alert,
  Button,
  CheckIcon,
  ColorSwatch,
  Group,
  Modal,
  Select,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { useState } from "react";
import {
  FieldInput,
  OptionsEditor,
  QueryEditor,
  useFieldSuggestions,
} from "../../event-binding/editors.tsx";
import { STATUS_COLORS } from "../../event-binding/options.ts";
import { queryFilter } from "../../event-binding/query.ts";
import { t } from "../../i18n/index.ts";
import { type EventLayer, type LayerDefinition, newLayer } from "./layers.ts";
import { deleteLayer, saveLayer } from "./store.ts";

const WINDOWS = [
  { value: "1", label: t("tak.eventlayers.lastHour") },
  { value: "6", label: t("tak.eventlayers.last6Hours") },
  { value: "24", label: t("tak.eventlayers.last24Hours") },
  { value: "72", label: t("tak.eventlayers.last3Days") },
  { value: "168", label: t("tak.eventlayers.last7Days") },
  { value: "720", label: t("tak.eventlayers.last30Days") },
  { value: "all", label: t("tak.eventlayers.anyTime") },
];

/** Make or change a shared BattleLog layer; everyone sees it. */
export const LayerDialog = ({
  layer,
  onClose,
  onSaved,
}: {
  layer?: EventLayer;
  onClose: () => void;
  onSaved: (eventId: string | undefined) => void;
}) => {
  const [value, setValue] = useState<LayerDefinition>(layer?.definition ?? newLayer());
  const [problem, setProblem] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const suggestions = useFieldSuggestions(value.query);
  const set = (patch: Partial<LayerDefinition>) => setValue((v) => ({ ...v, ...patch }));
  const valid = !!value.name.trim() && !!queryFilter(value.query);

  const run = async (action: () => Promise<{ error?: string; eventId?: string }>) => {
    setSaving(true);
    const { error, eventId } = await action();
    setSaving(false);
    if (error) return setProblem(error);
    onSaved(eventId);
    onClose();
  };

  return (
    <Modal
      opened
      onClose={onClose}
      title={layer ? t("tak.eventlayers.editLayer") : t("tak.eventlayers.newLayer")}
      size="lg"
    >
      <Stack gap="sm">
        <Text fz="xs" c="dimmed">
          {t("tak.eventlayers.layersAreSharedEveryoneSees")}
        </Text>
        <TextInput
          label={t("common.name")}
          size="xs"
          data-autofocus
          maxLength={80}
          value={value.name}
          onChange={(e) => set({ name: e.currentTarget.value })}
        />
        <QueryEditor query={value.query} onChange={(query) => set({ query })} />
        <Select
          label={t("tak.eventlayers.eventsFrom")}
          size="xs"
          data={WINDOWS}
          value={value.windowHours === undefined ? "all" : String(value.windowHours)}
          onChange={(v) => set({ windowHours: !v || v === "all" ? undefined : Number(v) })}
          allowDeselect={false}
          comboboxProps={{ withinPortal: true }}
        />
        <Stack gap={4}>
          <Text fz="xs" fw={500}>
            {t("tak.eventlayers.colour")}
          </Text>
          <Group gap={4}>
            {STATUS_COLORS.map((color) => (
              <ColorSwatch
                key={color}
                size={20}
                color={`var(--mantine-color-${color}-5)`}
                component="button"
                style={{ cursor: "pointer" }}
                aria-label={color}
                onClick={() => set({ color })}
              >
                {value.color === color && <CheckIcon size={10} color="black" />}
              </ColorSwatch>
            ))}
          </Group>
        </Stack>
        <FieldInput
          label={t("common.label")}
          description={t("tak.eventlayers.aDataFieldToShow")}
          value={value.labelPath}
          suggestions={suggestions}
          onChange={(labelPath) => set({ labelPath })}
        />
        <FieldInput
          label={t("tak.eventlayers.colourBy")}
          description={t("tak.eventlayers.aDataFieldWhoseValue")}
          value={value.colorBy?.path ?? ""}
          suggestions={suggestions}
          onChange={(path) => set({ colorBy: { path, options: value.colorBy?.options ?? [] } })}
          onPick={(s) =>
            set({
              colorBy: {
                path: s.path,
                options: value.colorBy?.options.length
                  ? value.colorBy.options
                  : s.options.map((v) => ({ value: v, color: "gray" })),
              },
            })
          }
        />
        {value.colorBy?.path.trim() && (
          <OptionsEditor
            options={value.colorBy.options}
            onChange={(options) => set({ colorBy: { path: value.colorBy?.path ?? "", options } })}
          />
        )}
        {problem && (
          <Alert color="danger" variant="light">
            {problem}
          </Alert>
        )}
        <Group justify="space-between">
          {layer ? (
            <Button
              size="xs"
              variant={confirmDelete ? "filled" : "subtle"}
              color="danger"
              loading={saving}
              onClick={() =>
                confirmDelete ? void run(() => deleteLayer(layer)) : setConfirmDelete(true)
              }
            >
              {confirmDelete ? t("tak.eventlayers.deleteItForEveryone") : t("common.delete")}
            </Button>
          ) : (
            <span />
          )}
          <Group gap="xs">
            <Button size="xs" variant="default" onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button
              size="xs"
              disabled={!valid}
              loading={saving}
              onClick={() => void run(() => saveLayer(value, layer))}
            >
              {t("common.save")}
            </Button>
          </Group>
        </Group>
      </Stack>
    </Modal>
  );
};
