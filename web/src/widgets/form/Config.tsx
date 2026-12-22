import {
  ActionIcon,
  Button,
  Checkbox,
  CloseButton,
  Group,
  InputBase,
  Paper,
  SegmentedControl,
  Select,
  Stack,
  Switch,
  Text,
  TextInput,
  UnstyledButton,
} from "@mantine/core";
import {
  IconChevronDown,
  IconChevronRight,
  IconChevronUp,
  IconPlus,
  IconX,
} from "@tabler/icons-react";
import { useState } from "react";
import { SectionHeading } from "../../components/SectionHeading.tsx";
import type { WidgetConfigProps } from "../../dashboard/registry.ts";
import { SettingsSubview } from "../../dashboard/SettingsSubview.tsx";
import { reorder, SortableList } from "../../dashboard/SortableList.tsx";
import { TitleInput } from "../../dashboard/TitleInput.tsx";
import { UndoNotice } from "../../dashboard/UndoNotice.tsx";
import { FieldInput, QueryEditor, useFieldSuggestions } from "../../event-binding/editors.tsx";
import { optionalText } from "../../form-utils.ts";
import { ImageEditor } from "../../media/Images.tsx";
import {
  type DataInput,
  FIELD_TYPES,
  type FieldType,
  INPUT_OPTIONS,
  OTHER_FIELD_TYPES,
  unusedEventFields,
} from "./field-types.ts";
import { MoreOptions } from "./MoreOptions.tsx";
import { optionsSummary } from "./options.ts";
import { OptionsEditor } from "./OptionsEditor.tsx";
import {
  buildEvent,
  dataKey,
  EMPTY_EVENT_SELECT,
  EVENT_FIELDS,
  type EventFieldName,
  type EventSelect,
  fieldLabel,
  type FormConfig,
  type FormField,
  KEY_MAX,
  relabel,
  storeDataKeys,
  switchInput,
  type VisibleField,
} from "./widget.ts";

/** The schema's limit on a form's fields. */
const MAX_FIELDS = 30;

const DescriptionInput = ({
  field,
  setField,
}: {
  field: VisibleField;
  setField: (id: string, patch: Partial<FormField>) => void;
}) => (
  <TextInput
    label="Description (optional)"
    placeholder="Hint shown under the label"
    size="xs"
    value={field.description ?? ""}
    onChange={(e) => setField(field.id, { description: optionalText(e.currentTarget.value) })}
  />
);

const fieldName = (field: FormField) =>
  field.kind === "fixed"
    ? `Fixed value${field.value ? `: ${field.value}` : ""}`
    : fieldLabel(field) || "Custom field";

const EventSelectEditor = ({
  select,
  onChange,
}: {
  select: EventSelect;
  onChange: (next: EventSelect) => void;
}) => {
  const suggestions = useFieldSuggestions(select);
  const setRule = (id: string, patch: Partial<EventSelect["writeBack"][number]>) =>
    onChange({
      ...select,
      writeBack: select.writeBack.map((r) => (r.id === id ? { ...r, ...patch } : r)),
    });
  return (
    <Stack gap={4}>
      <SectionHeading>Options: events matching</SectionHeading>
      <QueryEditor query={select} onChange={onChange} />
      <FieldInput
        label="Option label"
        description="Data field shown for each option (and stored as the label); header when empty"
        value={select.labelField}
        suggestions={suggestions}
        onChange={(labelField) => onChange({ ...select, labelField })}
      />
      <TextInput
        label="Text when empty"
        size="xs"
        placeholder="No options available"
        value={select.emptyText}
        onChange={(e) => onChange({ ...select, emptyText: e.currentTarget.value })}
      />
      <SectionHeading>On submit, update the picked event</SectionHeading>
      {select.writeBack.map((rule) => (
        <Group key={rule.id} gap={6} wrap="nowrap" align="flex-end">
          <FieldInput
            label="Field"
            value={rule.field}
            suggestions={suggestions}
            onChange={(field) => setRule(rule.id, { field })}
          />
          <Select
            label="Set to"
            size="xs"
            w={150}
            data={[
              { value: "text", label: "Value" },
              { value: "reference", label: "This submission" },
            ]}
            value={rule.set}
            onChange={(set) => set && setRule(rule.id, { set: set as typeof rule.set })}
          />
          {rule.set === "text" && (
            <TextInput
              label="Value"
              size="xs"
              style={{ flex: 1 }}
              value={rule.value}
              onChange={(e) => setRule(rule.id, { value: e.currentTarget.value })}
            />
          )}
          <ActionIcon
            variant="subtle"
            color="gray"
            aria-label="Remove update"
            onClick={() =>
              onChange({ ...select, writeBack: select.writeBack.filter((r) => r.id !== rule.id) })
            }
          >
            <IconX size={14} />
          </ActionIcon>
        </Group>
      ))}
      <Button
        size="compact-xs"
        variant="default"
        onClick={() =>
          onChange({
            ...select,
            writeBack: [
              ...select.writeBack,
              { id: crypto.randomUUID(), field: "", set: "text", value: "" },
            ],
          })
        }
      >
        Add update
      </Button>
    </Stack>
  );
};

const FieldTypeList = ({
  types,
  fields,
  onPick,
}: {
  types: FieldType[];
  fields: FormField[];
  onPick: (field: FormField) => void;
}) => (
  <>
    {types.map((type) => {
      const field = type.create(fields, crypto.randomUUID());
      return (
        <UnstyledButton
          key={type.id}
          disabled={!field}
          opacity={field ? 1 : 0.5}
          onClick={() => field && onPick(field)}
        >
          <Paper withBorder bg="transparent" px="sm" py={8}>
            <Group justify="space-between" wrap="nowrap">
              <div>
                <Text fz="sm" fw={600}>
                  {type.name}
                </Text>
                <Text fz="xs" c="dimmed">
                  {field ? type.help : "All of them are in the form"}
                </Text>
              </div>
              <IconPlus size={16} color="var(--mantine-color-dimmed)" />
            </Group>
          </Paper>
        </UnstyledButton>
      );
    })}
  </>
);

type View = "fields" | "add" | "more" | { optionsOf: string };

const FormConfigForm = ({ config, onChange }: WidgetConfigProps<FormConfig>) => {
  const setFields = (fields: FormField[]) => onChange({ ...config, fields });
  const setField = (id: string, patch: Partial<FormField>) =>
    setFields(config.fields.map((f) => (f.id === id ? ({ ...f, ...patch } as FormField) : f)));
  /** Fields added since the settings opened: their key follows the label until they close. */
  const [added, setAdded] = useState<string[]>([]);
  /** The data key input being typed in, and the key to keep if it is emptied. */
  const [keyEdit, setKeyEdit] = useState<{ id: string; text: string; before?: string }>();
  const [view, setView] = useState<View>("fields");
  const [openId, setOpenId] = useState<string | null>(null);
  /** The field just added, whose label takes the focus. */
  const [focusId, setFocusId] = useState<string | null>(null);
  const [advanced, setAdvanced] = useState(false);
  const [removed, setRemoved] = useState<{ field: FormField; index: number }>();

  const open = (id: string | null) => {
    setOpenId(id);
    setFocusId(null);
    setAdvanced(false);
  };
  const add = (field: FormField) => {
    setAdded((ids) => [...ids, field.id]);
    setFields([...config.fields, field]);
    open(field.id);
    setFocusId(field.id);
    setView("fields");
  };
  const remove = (id: string) => {
    const index = config.fields.findIndex((f) => f.id === id);
    const field = config.fields[index];
    if (!field) return;
    setRemoved({ field, index });
    setFields(config.fields.filter((f) => f.id !== id));
    if (openId === id) open(null);
  };
  const undoRemove = () => {
    if (!removed) return;
    const fields = [...config.fields];
    fields.splice(removed.index, 0, removed.field);
    setFields(fields);
    setRemoved(undefined);
  };
  /** The config as closing the settings would leave it, to show the key a new field gets. */
  const closed = storeDataKeys(config, {
    ...config,
    fields: config.fields.filter((f) => !added.includes(f.id)),
  });
  const hasCoordinates = config.fields.some(
    (f) => f.kind === "event" && f.field === "locationPoint",
  );
  const unused = unusedEventFields(config.fields);
  /** Props that focus and select the label of the field just added. */
  const labelFocus = (id: string) =>
    focusId === id
      ? {
          autoFocus: true,
          onFocus: (e: React.FocusEvent<HTMLInputElement>) => e.currentTarget.select(),
        }
      : {};

  const fieldEditor = (field: FormField, index: number) => (
    <Paper bg="dark.6" p="sm">
      <Stack gap="xs">
        {field.kind === "event" && (
          <>
            <Select
              label="Event field"
              size="xs"
              allowDeselect={false}
              data={Object.entries(EVENT_FIELDS).map(([value, label]) => ({
                value,
                label,
                disabled: value !== field.field && !unused.includes(value as EventFieldName),
              }))}
              value={field.field}
              onChange={(v) => v && setField(field.id, { field: v as EventFieldName })}
            />
            <TextInput
              label="Label"
              size="xs"
              maxLength={60}
              placeholder={EVENT_FIELDS[field.field]}
              {...labelFocus(field.id)}
              value={field.label ?? ""}
              onChange={(e) => setField(field.id, { label: e.currentTarget.value })}
            />
            <DescriptionInput field={field} setField={setField} />
            {field.field === "eventTime" && (
              <Checkbox
                size="xs"
                label="Hide Now button"
                checked={field.hideNowButton ?? false}
                onChange={(e) =>
                  setField(field.id, { hideNowButton: e.currentTarget.checked || undefined })
                }
              />
            )}
            {field.field === "locationPoint" && (
              <Checkbox
                size="xs"
                label="Enter as MGRS"
                description="One MGRS reference instead of latitude and longitude; other text is refused"
                checked={field.format === "mgrs"}
                onChange={(e) =>
                  setField(field.id, { format: e.currentTarget.checked ? "mgrs" : undefined })
                }
              />
            )}
          </>
        )}

        {field.kind === "referenceImages" && (
          <>
            <TextInput
              label="Label"
              size="xs"
              maxLength={60}
              {...labelFocus(field.id)}
              value={field.label}
              onChange={(e) => setField(field.id, { label: e.currentTarget.value })}
            />
            <DescriptionInput field={field} setField={setField} />
            <ImageEditor
              mode="reference"
              label="Read-only images shown on the form and omitted from responses"
              items={field.images}
              onChange={(images) => setField(field.id, { images })}
            />
          </>
        )}
        {field.kind === "data" && (
          <>
            <TextInput
              label="Label"
              size="xs"
              maxLength={60}
              {...labelFocus(field.id)}
              value={field.label}
              onChange={(e) => {
                const label = e.currentTarget.value;
                setField(field.id, added.includes(field.id) ? { label } : relabel(field, label));
              }}
            />
            <Select
              label="Answer type"
              size="xs"
              allowDeselect={false}
              data={INPUT_OPTIONS}
              value={field.input}
              onChange={(v) =>
                v &&
                setField(field.id, {
                  ...switchInput(field, v as DataInput),
                  ...(v === "event" && !field.eventSelect
                    ? { eventSelect: EMPTY_EVENT_SELECT }
                    : {}),
                })
              }
            />
            {field.input === "multiselect" && (
              <Select
                label="Shown as"
                size="xs"
                allowDeselect={false}
                data={[
                  { value: "checkboxes", label: "Checkboxes" },
                  { value: "dropdown", label: "Dropdown" },
                ]}
                value={field.display ?? "checkboxes"}
                onChange={(v) =>
                  setField(field.id, { display: v === "dropdown" ? "dropdown" : "checkboxes" })
                }
              />
            )}
            {["select", "radio", "multiselect"].includes(field.input) && (
              <InputBase
                component="button"
                type="button"
                label="Options"
                size="xs"
                pointer
                rightSection={<IconChevronRight size={14} />}
                rightSectionPointerEvents="none"
                onClick={() => {
                  setFocusId(null);
                  setView({ optionsOf: field.id });
                }}
              >
                <Text inherit truncate c={field.options.length ? undefined : "dimmed"}>
                  {optionsSummary(field.options) || "Add options"}
                </Text>
              </InputBase>
            )}
            {field.input === "event" && (
              <EventSelectEditor
                select={field.eventSelect ?? EMPTY_EVENT_SELECT}
                onChange={(eventSelect) => setField(field.id, { eventSelect })}
              />
            )}
            {field.input === "tak" && (
              <Checkbox
                size="xs"
                label="Also set Coordinates from the item"
                description={
                  hasCoordinates
                    ? "Where the item is when picked; it doesn't follow the item later"
                    : "Add an event field “Coordinates” for this to apply"
                }
                checked={field.takSetsLocation ?? false}
                onChange={(e) =>
                  setField(field.id, { takSetsLocation: e.currentTarget.checked || undefined })
                }
              />
            )}
          </>
        )}

        {field.kind === "fixed" && (
          <Group wrap="nowrap" align="flex-end">
            <SegmentedControl
              size="xs"
              data={[
                { label: "Tag", value: "tags" },
                { label: "Data", value: "data" },
                { label: "Header", value: "header" },
              ]}
              value={field.target}
              onChange={(target) => setField(field.id, { target: target as typeof field.target })}
            />
            {field.target === "data" && (
              <TextInput
                label="Key"
                size="xs"
                style={{ flex: 1 }}
                value={field.key ?? ""}
                onChange={(e) => setField(field.id, { key: e.currentTarget.value })}
              />
            )}
            <TextInput
              label="Value"
              size="xs"
              style={{ flex: 1 }}
              value={field.value}
              onChange={(e) => setField(field.id, { value: e.currentTarget.value })}
            />
          </Group>
        )}
        {field.kind === "data" && <DescriptionInput field={field} setField={setField} />}
        <Group justify="space-between" wrap="nowrap">
          {field.kind === "fixed" || field.kind === "referenceImages" ? (
            <span />
          ) : (
            <Switch
              label="Required"
              size="sm"
              checked={field.required ?? false}
              onChange={(e) => setField(field.id, { required: e.currentTarget.checked })}
            />
          )}
          <Group gap={4} wrap="nowrap">
            <ActionIcon
              variant="subtle"
              color="gray"
              size="sm"
              aria-label={`Close ${fieldName(field)}`}
              aria-expanded
              onClick={() => open(null)}
            >
              <IconChevronUp size={16} />
            </ActionIcon>
            <CloseButton
              size="sm"
              aria-label={`Remove ${fieldName(field)}`}
              onClick={() => remove(field.id)}
            />
          </Group>
        </Group>
        {field.kind === "data" && (
          <>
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
              <TextInput
                label="Data key"
                size="xs"
                maxLength={KEY_MAX}
                placeholder={dataKey(closed.fields[index] as typeof field)}
                value={keyEdit?.id === field.id ? keyEdit.text : (field.key ?? "")}
                onChange={(e) => {
                  const text = e.currentTarget.value;
                  const before =
                    keyEdit?.id === field.id
                      ? keyEdit.before
                      : added.includes(field.id)
                        ? field.key
                        : dataKey(field).slice(0, KEY_MAX);
                  setKeyEdit({ id: field.id, text, before });
                  setField(field.id, { key: text.trim() ? text : before });
                }}
                onBlur={() => setKeyEdit(undefined)}
              />
            )}
          </>
        )}
      </Stack>
    </Paper>
  );

  if (view === "add") {
    return (
      <SettingsSubview title="Add field" onBack={() => setView("fields")}>
        <Text fz="xs" c="dimmed">
          Pick the kind of answer you want.
        </Text>
        <FieldTypeList types={FIELD_TYPES} fields={config.fields} onPick={add} />
        <SectionHeading>Other</SectionHeading>
        <FieldTypeList types={OTHER_FIELD_TYPES} fields={config.fields} onPick={add} />
      </SettingsSubview>
    );
  }
  if (view === "more") {
    return (
      <SettingsSubview title="More options" onBack={() => setView("fields")}>
        <MoreOptions config={config} onChange={onChange} />
      </SettingsSubview>
    );
  }
  if (view !== "fields") {
    const field = config.fields.find((f) => f.id === view.optionsOf);
    if (field?.kind === "data") {
      return (
        <SettingsSubview title={`Options for ${fieldName(field)}`} onBack={() => setView("fields")}>
          <OptionsEditor
            options={field.options}
            onChange={(options) => setField(field.id, { options })}
          />
        </SettingsSubview>
      );
    }
  }

  return (
    <Stack>
      <TitleInput value={config.title} onChange={(title) => onChange({ ...config, title })} />

      <Stack gap="xs">
        <Group justify="space-between" wrap="nowrap">
          <SectionHeading>Fields</SectionHeading>
          <Button
            size="xs"
            variant="default"
            disabled={config.fields.length >= MAX_FIELDS}
            onClick={() => {
              setFocusId(null);
              setView("add");
            }}
          >
            Add
          </Button>
        </Group>
        <SortableList
          items={config.fields.map((field, index) => ({
            id: field.id,
            label: fieldName(field),
            mark: "required" in field && field.required ? " *" : undefined,
            content: field.id === openId ? fieldEditor(field, index) : undefined,
          }))}
          onMove={(from, to) => setFields(reorder(config.fields, from, to))}
          onOpen={open}
          onRemove={remove}
        />
        {!config.fields.some((f) => f.kind === "event" && f.field === "header") && (
          <Text fz="xs" c="dimmed">
            New events use the header “{buildEvent(config, {}).header}”. Add an event field
            “Header”, or a fixed value targeting Header, to change that.
          </Text>
        )}
        {removed && (
          <UndoNotice
            key={removed.field.id}
            message={`Removed “${fieldName(removed.field)}”`}
            onUndo={undoRemove}
            onExpire={() => setRemoved(undefined)}
          />
        )}
      </Stack>

      <Button
        variant="default"
        size="xs"
        fullWidth
        justify="space-between"
        rightSection={<IconChevronRight size={14} />}
        onClick={() => {
          setFocusId(null);
          setView("more");
        }}
      >
        More options
      </Button>
    </Stack>
  );
};

export default FormConfigForm;
