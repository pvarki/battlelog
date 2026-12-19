import {
  Button,
  Group,
  NumberInput,
  SegmentedControl,
  Select,
  Stack,
  Switch,
  Text,
  TextInput,
} from "@mantine/core";
import { useState } from "react";
import { SectionHeading } from "../../components/SectionHeading.tsx";
import { ItemCard, moveItem } from "../../dashboard/ItemCard.tsx";
import type { WidgetConfigProps } from "../../dashboard/registry.ts";
import { TitleInput } from "../../dashboard/TitleInput.tsx";
import type { FieldSuggestion } from "../../event-binding/detect.ts";
import {
  FieldInput,
  OptionsEditor,
  QueryEditor,
  useFieldSuggestions,
} from "../../event-binding/editors.tsx";
import { t } from "../../i18n/index.ts";
import { FilterInput } from "./FilterInput.tsx";
import { isFilterActive } from "./table.ts";
import {
  BUILTIN_SOURCES,
  columnLabel,
  type EventTableConfig,
  SOURCE_LABEL,
  type TableColumn,
} from "./widget.ts";

function WidthSetting({
  width,
  onChange,
}: {
  width: number | undefined;
  onChange: (width: number | undefined) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <TextInput
      size="xs"
      label={t("widgets.eventtable.columnWidthPx")}
      inputMode="numeric"
      placeholder={t("widgets.eventtable.auto")}
      value={draft ?? String(width ?? "")}
      onChange={(e) => setDraft(e.currentTarget.value)}
      onBlur={() => {
        if (draft === null) return;
        const value = draft.trim();
        if (!value) onChange(undefined);
        else if (Number.isFinite(Number(value)))
          onChange(Math.max(48, Math.min(1200, Math.round(Number(value)))));
        setDraft(null);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
    />
  );
}

const KIND_OPTIONS = [
  { label: t("kind.text"), value: "text" },
  { label: t("kind.count"), value: "count" },
  { label: t("kind.choice"), value: "choice" },
  { label: t("kind.boolean"), value: "boolean" },
  { label: t("widgets.eventtable.images"), value: "images" },
];

const RESERVED_SORT_KEYS = ["header", "created"];

const SOURCE_OPTIONS = (["data", ...BUILTIN_SOURCES] as const).map((value) => ({
  value,
  label: SOURCE_LABEL[value],
}));

/** A picked suggestion fills what the user hasn't set yet: label, and kind/options while still default. */
const fromSuggestion = (col: TableColumn, s: FieldSuggestion): Partial<TableColumn> => ({
  field: s.path,
  ...(col.label.trim() ? {} : { label: s.path.split(".").at(-1) ?? s.path }),
  ...(col.kind === "text" && col.options.length === 0
    ? { kind: s.kind, options: s.options.map((value) => ({ value, color: "gray" as const })) }
    : {}),
});

const EventTableConfigForm = ({ config, onChange }: WidgetConfigProps<EventTableConfig>) => {
  const suggestions = useFieldSuggestions(config);
  const setColumns = (columns: TableColumn[]) => onChange({ ...config, columns });
  const setColumn = (id: string, patch: Partial<TableColumn>) =>
    setColumns(config.columns.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  const addColumn = (kind: "text" | "images") =>
    setColumns([
      ...config.columns,
      {
        id: crypto.randomUUID(),
        label: kind === "images" ? "Image" : "",
        source: "data",
        field: kind === "images" ? "images" : "",
        kind,
        options: [],
        editable: false,
      },
    ]);

  return (
    <Stack>
      <TitleInput value={config.title} onChange={(title) => onChange({ ...config, title })} />
      <QueryEditor query={config} onChange={onChange} />
      <Group wrap="nowrap" align="flex-end">
        <Select
          label={t("eventTable.defaultOrder")}
          size="xs"
          style={{ flex: 1 }}
          data={[
            { value: "header", label: t("field.header") },
            { value: "created", label: t("field.created") },
            // A column id equal to a reserved key (older default configs used
            // "header") would be a duplicate option, which Mantine rejects.
            ...config.columns
              .filter((c) => !RESERVED_SORT_KEYS.includes(c.id))
              .map((c) => ({ value: c.id, label: columnLabel(c) })),
          ]}
          value={config.sortBy}
          onChange={(sortBy) => sortBy && onChange({ ...config, sortBy })}
        />
        <SegmentedControl
          size="xs"
          data={[
            { label: t("eventTable.asc"), value: "asc" },
            { label: t("eventTable.desc"), value: "desc" },
          ]}
          value={config.sortDir}
          onChange={(dir) => onChange({ ...config, sortDir: dir as EventTableConfig["sortDir"] })}
        />
        <NumberInput
          label={t("eventTable.maxRows")}
          size="xs"
          w={90}
          min={1}
          max={500}
          value={config.rowLimit}
          onChange={(n) => typeof n === "number" && onChange({ ...config, rowLimit: n })}
        />
      </Group>

      <Group>
        <Switch
          size="xs"
          label={t("eventTable.allowSorting")}
          checked={config.allowSorting}
          onChange={(e) => onChange({ ...config, allowSorting: e.currentTarget.checked })}
        />
        <Switch
          size="xs"
          label={t("eventTable.allowFiltering")}
          description={t("eventTable.allowFilteringHint")}
          checked={config.allowFiltering}
          onChange={(e) => onChange({ ...config, allowFiltering: e.currentTarget.checked })}
        />
        <Switch
          size="xs"
          label={t("widgets.eventtable.followTheMapSelection")}
          description={t("widgets.eventtable.whileATakItemIs")}
          checked={config.followTakSelection ?? false}
          onChange={(e) =>
            onChange({ ...config, followTakSelection: e.currentTarget.checked || undefined })
          }
        />
      </Group>

      <SectionHeading>{t("eventTable.columns")}</SectionHeading>
      {config.columns.map((col, index) => (
        <ItemCard
          key={col.id}
          name={columnLabel(col)}
          onRemove={() => setColumns(config.columns.filter((c) => c.id !== col.id))}
          move={{
            index,
            count: config.columns.length,
            onMove: (by) => setColumns(moveItem(config.columns, index, by)),
          }}
        >
          <Stack gap={4}>
            <Group wrap="nowrap" align="flex-end">
              <Select
                label={t("eventTable.shows")}
                size="xs"
                w={130}
                data={SOURCE_OPTIONS}
                value={col.source}
                onChange={(source) =>
                  source &&
                  setColumn(col.id, { source: source as TableColumn["source"], editable: false })
                }
              />
              <TextInput
                label={t("common.label")}
                size="xs"
                style={{ flex: 1 }}
                placeholder={columnLabel(col)}
                value={col.label}
                onChange={(e) => setColumn(col.id, { label: e.currentTarget.value })}
              />
            </Group>
            <WidthSetting width={col.width} onChange={(width) => setColumn(col.id, { width })} />
            {col.source === "data" && (
              <>
                <FieldInput
                  label={t("common.field")}
                  description={t("eventTable.fieldHint")}
                  value={col.field}
                  suggestions={suggestions}
                  onChange={(field) => setColumn(col.id, { field })}
                  onPick={(s) => setColumn(col.id, fromSuggestion(col, s))}
                />
                <SegmentedControl
                  size="xs"
                  data={KIND_OPTIONS}
                  value={col.kind}
                  onChange={(kind) => setColumn(col.id, { kind: kind as TableColumn["kind"] })}
                />
              </>
            )}
            {(col.source === "data" || col.source === "header") && (
              <Switch
                size="xs"
                label={t("eventTable.allowEditing")}
                checked={col.editable}
                onChange={(e) => setColumn(col.id, { editable: e.currentTarget.checked })}
              />
            )}
            {col.source === "data" && col.kind === "choice" && (
              <OptionsEditor
                options={col.options}
                onChange={(options) => setColumn(col.id, { options })}
              />
            )}
            <Stack gap={2}>
              <Text fz="xs" fw={500}>
                {t("eventTable.defaultFilter")}
              </Text>
              <FilterInput
                column={col}
                seen={[]}
                filter={col.defaultFilter ?? {}}
                onChange={(next) =>
                  setColumn(col.id, { defaultFilter: isFilterActive(next) ? next : undefined })
                }
              />
            </Stack>
          </Stack>
        </ItemCard>
      ))}
      <Group grow>
        <Button
          size="xs"
          variant="default"
          disabled={config.columns.length >= 30}
          onClick={() => addColumn("text")}
        >
          {t("common.addColumn")}
        </Button>
        <Button
          size="xs"
          variant="default"
          disabled={config.columns.length >= 30}
          onClick={() => addColumn("images")}
        >
          {t("widgets.eventtable.addImageColumn")}
        </Button>
      </Group>
    </Stack>
  );
};

export default EventTableConfigForm;
