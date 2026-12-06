import {
  ActionIcon,
  Button,
  Checkbox,
  Divider,
  Group,
  Menu,
  SegmentedControl,
  Select,
  Stack,
  TagsInput,
  Text,
  TextInput,
} from "@mantine/core";
import { IconX } from "@tabler/icons-react";
import { optionalText } from "../../dashboard/form-utils.ts";
import { ItemCard, moveItem } from "../../dashboard/ItemCard.tsx";
import type { WidgetConfigProps } from "../../dashboard/registry.ts";
import { TitleInput } from "../../dashboard/TitleInput.tsx";
import { FieldInput, QueryEditor, useFieldSuggestions } from "../../event-binding/editors.tsx";
import { t } from "../../i18n/index.ts";
import {
  buildEvent,
  EMPTY_EVENT_SELECT,
  EVENT_FIELDS,
  type EventFieldName,
  type EventSelect,
  fieldLabel,
  type FormConfig,
  type FormField,
  slugify,
  type VisibleField,
} from "./widget.ts";

const EVENT_FIELD_OPTIONS = Object.entries(EVENT_FIELDS).map(([value, label]) => ({
  value,
  label,
}));

const DescriptionInput = ({
  field,
  setField,
}: {
  field: VisibleField;
  setField: (id: string, patch: Partial<FormField>) => void;
}) => (
  <TextInput
    label={t("common.description")}
    placeholder={t("form.descriptionPlaceholder")}
    size="xs"
    value={field.description ?? ""}
    onChange={(e) => setField(field.id, { description: optionalText(e.currentTarget.value) })}
  />
);

const FIELD_KIND_LABEL: Record<FormField["kind"], string> = {
  event: t("form.kind.event"),
  data: t("form.kind.data"),
  fixed: t("form.kind.fixed"),
};

const fieldName = (field: FormField) =>
  (field.kind !== "fixed" && fieldLabel(field)) || FIELD_KIND_LABEL[field.kind].toLowerCase();

const INPUT_OPTIONS = [
  { value: "text", label: t("form.input.text") },
  { value: "textarea", label: t("form.input.textarea") },
  { value: "number", label: t("form.input.number") },
  { value: "select", label: t("form.input.select") },
  { value: "checkbox", label: t("form.input.checkbox") },
  { value: "event", label: t("form.input.event") },
];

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
      <Text fz="xs" fw={500}>
        {t("form.optionsFrom")}
      </Text>
      <QueryEditor query={select} onChange={onChange} />
      <FieldInput
        label={t("form.optionLabel")}
        description={t("form.optionLabelHint")}
        value={select.labelField}
        suggestions={suggestions}
        onChange={(labelField) => onChange({ ...select, labelField })}
      />
      <TextInput
        label={t("form.emptyText")}
        size="xs"
        placeholder={t("form.noOptions")}
        value={select.emptyText}
        onChange={(e) => onChange({ ...select, emptyText: e.currentTarget.value })}
      />
      <Text fz="xs" fw={500} mt={4}>
        {t("form.writeBackTitle")}
      </Text>
      {select.writeBack.map((rule) => (
        <Group key={rule.id} gap={6} wrap="nowrap" align="flex-end">
          <FieldInput
            label={t("common.field")}
            value={rule.field}
            suggestions={suggestions}
            onChange={(field) => setRule(rule.id, { field })}
          />
          <Select
            label={t("form.setTo")}
            size="xs"
            w={150}
            data={[
              { value: "text", label: t("common.value") },
              { value: "reference", label: t("form.thisSubmission") },
            ]}
            value={rule.set}
            onChange={(set) => set && setRule(rule.id, { set: set as typeof rule.set })}
          />
          {rule.set === "text" && (
            <TextInput
              label={t("common.value")}
              size="xs"
              style={{ flex: 1 }}
              value={rule.value}
              onChange={(e) => setRule(rule.id, { value: e.currentTarget.value })}
            />
          )}
          <ActionIcon
            variant="subtle"
            color="gray"
            aria-label={t("form.removeUpdate")}
            onClick={() =>
              onChange({ ...select, writeBack: select.writeBack.filter((r) => r.id !== rule.id) })
            }
          >
            <IconX size={14} stroke={1.5} />
          </ActionIcon>
        </Group>
      ))}
      <Button
        size="compact-xs"
        variant="subtle"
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
        {t("form.addUpdate")}
      </Button>
    </Stack>
  );
};

const FormConfigForm = ({ config, onChange }: WidgetConfigProps<FormConfig>) => {
  const setFields = (fields: FormField[]) => onChange({ ...config, fields });
  const setField = (id: string, patch: Partial<FormField>) =>
    setFields(config.fields.map((f) => (f.id === id ? ({ ...f, ...patch } as FormField) : f)));
  const add = (field: FormField) => setFields([...config.fields, field]);

  return (
    <Stack>
      <Divider label={t("common.general")} labelPosition="left" />
      <TitleInput value={config.title} onChange={(title) => onChange({ ...config, title })} />
      <TextInput
        label={t("form.reportType")}
        description={t("form.reportTypeHint", { type: `form-${config.reportType || "…"}` })}
        value={config.reportType}
        onChange={(e) => onChange({ ...config, reportType: e.currentTarget.value })}
      />
      <TextInput
        label={t("form.submitLabel")}
        placeholder={t("form.submit")}
        value={config.submitLabel ?? ""}
        onChange={(e) =>
          onChange({
            ...config,
            submitLabel: optionalText(e.currentTarget.value),
          })
        }
      />
      <Checkbox
        label={t("form.allowEditing")}
        description={t("form.allowEditingHint")}
        checked={config.allowEdit ?? false}
        onChange={(e) => onChange({ ...config, allowEdit: e.currentTarget.checked || undefined })}
      />

      <Divider label={t("form.fields")} labelPosition="left" />
      {config.fields.map((field, index) => (
        <ItemCard
          key={field.id}
          label={FIELD_KIND_LABEL[field.kind]}
          name={fieldName(field)}
          onRemove={() => setFields(config.fields.filter((f) => f.id !== field.id))}
          move={{
            index,
            count: config.fields.length,
            onMove: (by) => setFields(moveItem(config.fields, index, by)),
          }}
        >
          <Stack gap="xs">
            {field.kind === "event" && (
              <>
                <Group wrap="nowrap" align="flex-end">
                  <Select
                    label={t("common.field")}
                    size="xs"
                    style={{ flex: 1 }}
                    data={EVENT_FIELD_OPTIONS}
                    value={field.field}
                    onChange={(v) => v && setField(field.id, { field: v as EventFieldName })}
                  />
                  <TextInput
                    label={t("common.label")}
                    size="xs"
                    style={{ flex: 1 }}
                    placeholder={EVENT_FIELDS[field.field]}
                    value={field.label ?? ""}
                    onChange={(e) => setField(field.id, { label: e.currentTarget.value })}
                  />
                  <Checkbox
                    size="xs"
                    label={t("common.required")}
                    checked={field.required ?? false}
                    onChange={(e) => setField(field.id, { required: e.currentTarget.checked })}
                  />
                </Group>
                <DescriptionInput field={field} setField={setField} />
                {field.field === "eventTime" && (
                  <Checkbox
                    size="xs"
                    label={t("form.hideNow")}
                    checked={field.hideNowButton ?? false}
                    onChange={(e) =>
                      setField(field.id, {
                        hideNowButton: e.currentTarget.checked || undefined,
                      })
                    }
                  />
                )}
              </>
            )}

            {field.kind === "data" && (
              <>
                <Group wrap="nowrap" align="flex-end">
                  <TextInput
                    label={t("common.label")}
                    size="xs"
                    style={{ flex: 1 }}
                    value={field.label}
                    onChange={(e) => setField(field.id, { label: e.currentTarget.value })}
                  />
                  <TextInput
                    label={t("form.dataKey")}
                    size="xs"
                    style={{ flex: 1 }}
                    placeholder={slugify(field.label)}
                    value={field.key ?? ""}
                    onChange={(e) => setField(field.id, { key: e.currentTarget.value })}
                  />
                </Group>
                <Group wrap="nowrap" align="flex-end">
                  <Select
                    label={t("form.input")}
                    size="xs"
                    data={INPUT_OPTIONS}
                    value={field.input}
                    onChange={(v) =>
                      v &&
                      setField(field.id, {
                        input: v as typeof field.input,
                        ...(v === "event" && !field.eventSelect
                          ? { eventSelect: EMPTY_EVENT_SELECT }
                          : {}),
                      })
                    }
                  />
                  <Checkbox
                    size="xs"
                    label={t("common.required")}
                    checked={field.required ?? false}
                    onChange={(e) => setField(field.id, { required: e.currentTarget.checked })}
                  />
                </Group>
                <DescriptionInput field={field} setField={setField} />
                {field.input === "select" && (
                  <TagsInput
                    label={t("form.options")}
                    size="xs"
                    value={field.options}
                    onChange={(options) => setField(field.id, { options })}
                  />
                )}
                {field.input === "event" && (
                  <EventSelectEditor
                    select={field.eventSelect ?? EMPTY_EVENT_SELECT}
                    onChange={(eventSelect) => setField(field.id, { eventSelect })}
                  />
                )}
              </>
            )}

            {field.kind === "fixed" && (
              <Group wrap="nowrap" align="flex-end">
                <SegmentedControl
                  size="xs"
                  data={[
                    { label: t("field.tag"), value: "tags" },
                    { label: t("field.data"), value: "data" },
                    { label: t("field.header"), value: "header" },
                  ]}
                  value={field.target}
                  onChange={(target) =>
                    setField(field.id, { target: target as typeof field.target })
                  }
                />
                {field.target === "data" && (
                  <TextInput
                    label={t("form.key")}
                    size="xs"
                    style={{ flex: 1 }}
                    value={field.key ?? ""}
                    onChange={(e) => setField(field.id, { key: e.currentTarget.value })}
                  />
                )}
                <TextInput
                  label={t("common.value")}
                  size="xs"
                  style={{ flex: 1 }}
                  value={field.value}
                  onChange={(e) => setField(field.id, { value: e.currentTarget.value })}
                />
              </Group>
            )}
          </Stack>
        </ItemCard>
      ))}

      {!config.fields.some((f) => f.kind === "event" && f.field === "header") && (
        <Text fz="xs" c="dimmed">
          {t("form.noHeaderInput", {
            header: buildEvent(config, {}).header,
            field: t("field.header"),
          })}
        </Text>
      )}

      <Menu position="bottom-start">
        <Menu.Target>
          <Button variant="light">{t("form.addField")}</Button>
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Item
            onClick={() => add({ id: crypto.randomUUID(), kind: "event", field: "header" })}
          >
            {FIELD_KIND_LABEL.event}
          </Menu.Item>
          <Menu.Item
            onClick={() =>
              add({
                id: crypto.randomUUID(),
                kind: "data",
                label: t("form.fieldN", { n: config.fields.length + 1 }),
                input: "text",
                options: [],
              })
            }
          >
            {FIELD_KIND_LABEL.data}
          </Menu.Item>
          <Menu.Item
            onClick={() =>
              add({ id: crypto.randomUUID(), kind: "fixed", target: "tags", value: "" })
            }
          >
            {FIELD_KIND_LABEL.fixed}
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>
    </Stack>
  );
};

export default FormConfigForm;
