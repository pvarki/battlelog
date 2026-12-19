import {
  ActionIcon,
  Button,
  CloseButton,
  Group,
  Menu,
  NumberInput,
  Paper,
  SegmentedControl,
  Select,
  Stack,
  Switch,
  Text,
  TextInput,
} from "@mantine/core";
import { IconChevronDown, IconChevronRight, IconChevronUp } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { dashboardsApi, type Widget } from "../../api.ts";
import { SectionHeading } from "../../components/SectionHeading.tsx";
import { useDashboardWidgets } from "../../dashboard/DashboardWidgetsContext.ts";
import type { WidgetConfigProps } from "../../dashboard/registry.ts";
import { SettingsSubview } from "../../dashboard/SettingsSubview.tsx";
import { reorder, SortableList } from "../../dashboard/SortableList.tsx";
import { TitleInput } from "../../dashboard/TitleInput.tsx";
import { UndoNotice } from "../../dashboard/UndoNotice.tsx";
import type { FieldSuggestion } from "../../event-binding/detect.ts";
import {
  FieldInput,
  OptionsEditor,
  QueryEditor,
  useFieldSuggestions,
} from "../../event-binding/editors.tsx";
import { AddColumns } from "./AddColumns.tsx";
import { FilterInput } from "./FilterInput.tsx";
import {
  addableColumns,
  type ColumnChoice,
  type FormSource,
  formSources,
  inForm,
  sortChoices,
} from "./forms.ts";
import { isFilterActive } from "./table.ts";
import { ValuePicker } from "./ValuePicker.tsx";
import {
  BUILTIN_SOURCES,
  type ColumnFilter,
  columnLabel,
  type EventTableConfig,
  SOURCE_LABEL,
  type TableColumn,
} from "./widget.ts";

/** The schema's limit on a table's columns. */
const MAX_COLUMNS = 30;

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
      label="Column width (px)"
      inputMode="numeric"
      placeholder="Auto"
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
  { label: "Text", value: "text" },
  { label: "Count", value: "count" },
  { label: "Choice", value: "choice" },
  { label: "Multi", value: "multi" },
  { label: "Boolean", value: "boolean" },
  { label: "Images", value: "images" },
];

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

/** The forms of every view, the one on screen as it is now; null while loading. */
const useForms = (): { sources: FormSource[] | null; failed: boolean } => {
  const current = useDashboardWidgets();
  const [views, setViews] = useState<Widget[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const res = await dashboardsApi.dashboards.$get();
        if (!res.ok) throw new Error(String(res.status));
        const dashboards = await res.json();
        // Templates are copied into views before anyone posts with them.
        if (alive) setViews(dashboards.flatMap((d) => (d.isTemplate ? [] : d.widgets)));
      } catch {
        if (!alive) return;
        setFailed(true);
        setViews([]);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);
  return { sources: views && formSources([...current, ...views]), failed };
};

const CUSTOM = "custom";

const EventTableConfigForm = ({ config, onChange }: WidgetConfigProps<EventTableConfig>) => {
  const suggestions = useFieldSuggestions(config);
  const { sources, failed } = useForms();
  const [view, setView] = useState<"main" | "add" | "more">("main");
  const [openId, setOpenId] = useState<string | null>(null);
  const [advanced, setAdvanced] = useState(false);
  const [removed, setRemoved] = useState<{ column: TableColumn; index: number }>();
  /** Filter cards opened here; a card with a stored filter shows without this. */
  const [filterCards, setFilterCards] = useState<string[]>([]);

  const types = config.types
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
  const source = types.length === 1 ? sources?.find((s) => s.type === types[0]) : undefined;
  const custom = !!sources && !source && types.length > 0;

  const setColumns = (columns: TableColumn[]) => onChange({ ...config, columns });
  const setColumn = (id: string, patch: Partial<TableColumn>) =>
    setColumns(config.columns.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  const open = (id: string | null) => {
    setOpenId(id);
    setAdvanced(false);
  };
  const add = (choices: ColumnChoice[]) => {
    const added = choices.map((c) => ({ ...c, id: crypto.randomUUID(), editable: false }));
    setColumns([...config.columns, ...added]);
    // A column typed by hand still needs its field: open it there.
    const [first] = added;
    if (added.length === 1 && first?.source === "data" && !first.field) {
      setOpenId(first.id);
      setAdvanced(true);
    } else open(null);
    setView("main");
  };
  const remove = (id: string) => {
    const index = config.columns.findIndex((c) => c.id === id);
    const column = config.columns[index];
    if (!column) return;
    setRemoved({ column, index });
    setColumns(config.columns.filter((c) => c.id !== id));
    if (openId === id) open(null);
  };
  const undoRemove = () => {
    if (!removed) return;
    const columns = [...config.columns];
    columns.splice(removed.index, 0, removed.column);
    setColumns(columns);
    setRemoved(undefined);
  };

  const columnEditor = (col: TableColumn) => (
    <Paper bg="dark.6" p="sm">
      <Stack gap="xs">
        <TextInput
          label="Column label"
          size="xs"
          maxLength={60}
          placeholder={columnLabel(col)}
          value={col.label}
          onChange={(e) => setColumn(col.id, { label: e.currentTarget.value })}
        />
        <Group justify="space-between" wrap="nowrap">
          {col.source === "data" || col.source === "header" ? (
            <Switch
              size="sm"
              label="Allow editing in the table"
              checked={col.editable}
              onChange={(e) => setColumn(col.id, { editable: e.currentTarget.checked })}
            />
          ) : (
            <span />
          )}
          <Group gap={4} wrap="nowrap">
            <ActionIcon
              variant="subtle"
              color="gray"
              size="sm"
              aria-label={`Close ${columnLabel(col)}`}
              aria-expanded
              onClick={() => open(null)}
            >
              <IconChevronUp size={16} />
            </ActionIcon>
            <CloseButton
              size="sm"
              aria-label={`Remove ${columnLabel(col)}`}
              onClick={() => remove(col.id)}
            />
          </Group>
        </Group>
        <Button
          variant="subtle"
          color="gray"
          size="compact-xs"
          style={{ alignSelf: "flex-start" }}
          aria-expanded={advanced}
          rightSection={advanced ? <IconChevronUp size={14} /> : <IconChevronDown size={14} />}
          onClick={() => setAdvanced(!advanced)}
        >
          Advanced
        </Button>
        {advanced && (
          <>
            <Select
              label="Shows"
              size="xs"
              allowDeselect={false}
              data={SOURCE_OPTIONS}
              value={col.source}
              onChange={(next) =>
                next &&
                setColumn(col.id, { source: next as TableColumn["source"], editable: false })
              }
            />
            {col.source === "data" && (
              <>
                <FieldInput
                  label="Field"
                  description="Suggestions come from the events the query matches now"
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
            {col.source === "data" && (col.kind === "choice" || col.kind === "multi") && (
              <OptionsEditor
                options={col.options}
                onChange={(options) => setColumn(col.id, { options })}
              />
            )}
            <WidthSetting width={col.width} onChange={(width) => setColumn(col.id, { width })} />
          </>
        )}
      </Stack>
    </Paper>
  );

  const hasFilterCard = (c: TableColumn) =>
    filterCards.includes(c.id) || isFilterActive(c.defaultFilter);
  const setFilter = (col: TableColumn, next: ColumnFilter) => {
    if (!filterCards.includes(col.id)) setFilterCards([...filterCards, col.id]);
    setColumn(col.id, { defaultFilter: isFilterActive(next) ? next : undefined });
  };
  /** A choice column's values: what the form offers now, then the column's and the filter's own. */
  const choicesOf = (col: TableColumn): string[] => {
    if (col.source !== "data" || (col.kind !== "choice" && col.kind !== "multi")) return [];
    const offered = source?.fields.find((f) => f.source === "data" && f.field === col.field);
    return [
      ...new Set([
        ...(offered?.options ?? []).map((o) => o.value),
        ...col.options.map((o) => o.value),
        ...(col.defaultFilter?.values ?? []),
      ]),
    ];
  };

  if (view === "add") {
    return (
      <SettingsSubview title="Add columns" onBack={() => setView("main")}>
        <AddColumns
          candidates={addableColumns(
            source,
            suggestions.map((s) => ({
              label: s.path,
              source: "data",
              field: s.path,
              kind: s.kind,
              options: s.options.map((value) => ({ value, color: "gray" })),
            })),
            config.columns,
          )}
          room={MAX_COLUMNS - config.columns.length}
          onAdd={add}
        />
      </SettingsSubview>
    );
  }
  if (view === "more") {
    return (
      <SettingsSubview title="More options" onBack={() => setView("main")}>
        <SectionHeading>Events</SectionHeading>
        <QueryEditor query={config} onChange={onChange} />
        <SectionHeading>Table</SectionHeading>
        <NumberInput
          label="Max rows"
          size="xs"
          min={1}
          max={500}
          value={config.rowLimit}
          onChange={(n) => typeof n === "number" && onChange({ ...config, rowLimit: n })}
        />
        <Switch
          label="Allow sorting by column"
          checked={config.allowSorting}
          onChange={(e) => onChange({ ...config, allowSorting: e.currentTarget.checked })}
        />
        <Switch
          label="Allow filtering"
          description="Off: default filters still apply, as a fixed view"
          checked={config.allowFiltering}
          onChange={(e) => onChange({ ...config, allowFiltering: e.currentTarget.checked })}
        />
        <Switch
          label="Follow the map selection"
          description="While a TAK item is selected, only events linked to it"
          checked={config.followTakSelection ?? false}
          onChange={(e) =>
            onChange({ ...config, followTakSelection: e.currentTarget.checked || undefined })
          }
        />
      </SettingsSubview>
    );
  }

  const unfiltered = config.columns.filter((c) => !hasFilterCard(c));
  const sorts = sortChoices(config.columns);
  return (
    <Stack>
      <TitleInput value={config.title} onChange={(title) => onChange({ ...config, title })} />
      <Select
        label="Show events from"
        size="xs"
        allowDeselect={false}
        disabled={!sources}
        placeholder={sources ? "Pick a form" : "Loading…"}
        description={
          failed
            ? "Couldn't load the other views' forms. Event types can be typed under More options."
            : sources?.length === 0
              ? "No forms yet. Event types can be typed under More options."
              : undefined
        }
        data={[
          ...(sources ?? []).map((s) => ({ value: s.type, label: `${s.title} (form)` })),
          ...(custom ? [{ value: CUSTOM, label: "Custom" }] : []),
        ]}
        value={source?.type ?? (custom ? CUSTOM : null)}
        onChange={(type) => type && type !== CUSTOM && onChange({ ...config, types: type })}
      />

      <Stack gap="xs">
        <Group justify="space-between" wrap="nowrap">
          <SectionHeading>Columns</SectionHeading>
          <Button size="xs" variant="default" onClick={() => setView("add")}>
            Add
          </Button>
        </Group>
        <SortableList
          items={config.columns.map((col) => ({
            id: col.id,
            label: columnLabel(col),
            note: source && !inForm(source, col) ? "Not in the form any more" : undefined,
            content: col.id === openId ? columnEditor(col) : undefined,
          }))}
          onMove={(from, to) => setColumns(reorder(config.columns, from, to))}
          onOpen={open}
          onRemove={remove}
        />
        {removed && (
          <UndoNotice
            key={removed.column.id}
            message={`Removed “${columnLabel(removed.column)}”`}
            onUndo={undoRemove}
            onExpire={() => setRemoved(undefined)}
          />
        )}
      </Stack>

      <Stack gap="xs">
        <Group justify="space-between" wrap="nowrap">
          <SectionHeading>Filters</SectionHeading>
          <Menu position="bottom-end">
            <Menu.Target>
              <Button size="xs" variant="default" disabled={unfiltered.length === 0}>
                Add
              </Button>
            </Menu.Target>
            <Menu.Dropdown>
              {unfiltered.map((c) => (
                <Menu.Item key={c.id} onClick={() => setFilterCards([...filterCards, c.id])}>
                  {columnLabel(c)}
                </Menu.Item>
              ))}
            </Menu.Dropdown>
          </Menu>
        </Group>
        {config.columns.filter(hasFilterCard).map((col) => {
          const choices = choicesOf(col);
          return (
            <Paper key={col.id} bg="dark.6" p="sm">
              <Stack gap={4}>
                <Group justify="space-between" wrap="nowrap">
                  <Text fz="xs" fw={600} truncate>
                    {columnLabel(col)}
                  </Text>
                  <CloseButton
                    size="sm"
                    aria-label={`Remove the filter on ${columnLabel(col)}`}
                    onClick={() => {
                      setFilterCards(filterCards.filter((id) => id !== col.id));
                      setColumn(col.id, { defaultFilter: undefined });
                    }}
                  />
                </Group>
                {choices.length > 0 && !col.defaultFilter?.text ? (
                  <ValuePicker
                    label={columnLabel(col)}
                    values={choices}
                    selected={col.defaultFilter?.values}
                    onChange={(values) => setFilter(col, values ? { values } : {})}
                  />
                ) : (
                  <FilterInput
                    column={col}
                    seen={[]}
                    filter={col.defaultFilter ?? {}}
                    onChange={(next) => setFilter(col, next)}
                  />
                )}
              </Stack>
            </Paper>
          );
        })}
      </Stack>

      <Stack gap="xs">
        <SectionHeading>Sort</SectionHeading>
        <Select
          label="Sort by"
          size="xs"
          allowDeselect={false}
          data={sorts}
          value={`${config.sortDir}:${config.sortBy}`}
          onChange={(value) => {
            if (!value) return;
            const at = value.indexOf(":");
            onChange({
              ...config,
              sortDir: value.slice(0, at) as EventTableConfig["sortDir"],
              sortBy: value.slice(at + 1),
            });
          }}
        />
      </Stack>

      <Button
        variant="default"
        size="xs"
        fullWidth
        justify="space-between"
        rightSection={<IconChevronRight size={14} />}
        onClick={() => setView("more")}
      >
        More options
      </Button>
    </Stack>
  );
};

export default EventTableConfigForm;
