import { Checkbox, Group, NumberInput, Stack, TextInput } from "@mantine/core";
import { useDashboardWidgets } from "../../dashboard/DashboardWidgetsContext.ts";
import { EventPicker } from "../../dashboard/EventPicker.tsx";
import type { WidgetConfigProps } from "../../dashboard/registry.ts";
import { TitleInput } from "../../dashboard/TitleInput.tsx";
import { formulaSheetName } from "./external-reference.ts";
import { referenceDirectory, tableReferenceName } from "./references.ts";
import { tableColumnCount, tableColumns, type TableConfig, tableRowCount } from "./widget.ts";

const TableConfigForm = ({ config, onChange }: WidgetConfigProps<TableConfig>) => {
  const widgets = useDashboardWidgets();
  const referenceName = tableReferenceName(config);
  const referencesOn = !config.disableReferences;
  // This form's config is already part of the dashboard's widgets, so a name
  // that resolves as ambiguous is shared with at least one other table.
  const duplicate =
    referencesOn &&
    referenceName !== "" &&
    referenceDirectory(widgets).byName.get(referenceName.toLocaleLowerCase()) === "ambiguous";
  const referenceHelp = !referencesOn
    ? "References are off for this table."
    : referenceName
      ? `Other tables on this view refer to this one as =${formulaSheetName(referenceName)}!A1`
      : "Give the table a title or a reference name to use its cells in other tables.";

  return (
    <Stack>
      <TitleInput value={config.title} onChange={(title) => onChange({ ...config, title })} />

      <Checkbox
        label="References between tables"
        description="Formulas in this table can read other tables on this view, and other tables can read this one."
        checked={referencesOn}
        onChange={(event) =>
          onChange({ ...config, disableReferences: !event.currentTarget.checked })
        }
      />

      <TextInput
        label="Reference name"
        disabled={!referencesOn}
        placeholder={tableReferenceName({ title: config.title }) || "Same as the title"}
        description={referenceHelp}
        value={config.referenceName ?? ""}
        maxLength={64}
        error={
          duplicate
            ? "Another table on this view has the same name; formulas cannot tell them apart."
            : undefined
        }
        onChange={(event) => {
          const value = event.currentTarget.value;
          onChange({ ...config, referenceName: value === "" ? undefined : value });
        }}
      />

      <EventPicker
        eventType="table"
        description="The table follows this event's version chain. Pick another table widget's table to share its cells, or start fresh to create a new table on the next edit."
        value={config.eventId}
        onChange={(eventId) => onChange({ ...config, eventId })}
      />
      <Group grow align="flex-start">
        <NumberInput
          label="Columns"
          min={1}
          max={26}
          value={tableColumnCount(config.columnCount)}
          onChange={(value) => {
            if (typeof value === "number") {
              const columnCount = tableColumnCount(value);
              onChange({ ...config, columnCount, columns: tableColumns(columnCount) });
            }
          }}
        />
        <NumberInput
          label="Rows"
          min={1}
          max={500}
          value={tableRowCount(config.rowCount)}
          onChange={(value) => {
            if (typeof value === "number") {
              onChange({ ...config, rowCount: tableRowCount(value) });
            }
          }}
        />
      </Group>

      <Checkbox
        label="Show row numbers"
        checked={!config.hideRowNumbers}
        onChange={(event) => onChange({ ...config, hideRowNumbers: !event.currentTarget.checked })}
      />
      <Checkbox
        label="Show column headers"
        checked={!config.hideColumnHeaders}
        onChange={(event) =>
          onChange({ ...config, hideColumnHeaders: !event.currentTarget.checked })
        }
      />
      <Checkbox
        label="Show spreadsheet controls"
        description="Shows Univer's toolbar and formula bar above the sheet."
        checked={!config.hideWidgetHeader}
        onChange={(event) =>
          onChange({ ...config, hideWidgetHeader: !event.currentTarget.checked })
        }
      />
    </Stack>
  );
};

export default TableConfigForm;
