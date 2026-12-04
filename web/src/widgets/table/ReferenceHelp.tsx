import { Alert, Code, List, Modal, Stack, Table, Text, Title } from "@mantine/core";
import { useDashboardWidgets } from "../../dashboard/DashboardWidgetsContext.ts";
import { formulaSheetName } from "./external-reference.ts";
import { MAX_REFERENCED_TABLES, referenceDirectory } from "./references.ts";

type ReferenceHelpProps = {
  opened: boolean;
  onClose: () => void;
  /** This table's reference name; "" when it has neither title nor name. */
  sheetName: string;
  /** References are turned off in this table's settings. */
  referencesDisabled?: boolean;
};

/** Common spreadsheet functions, each with an example and what it gives. */
const BASIC_FUNCTIONS: ReadonlyArray<{ example: string; description: string }> = [
  { example: "=SUM(B2:B10)", description: "Adds up the numbers in a range" },
  { example: "=AVERAGE(B2:B10)", description: "Average of the numbers (there is no AVG)" },
  { example: "=MIN(B2:B10)", description: "Smallest number" },
  { example: "=MAX(B2:B10)", description: "Largest number" },
  { example: "=COUNT(B2:B10)", description: "How many cells hold a number" },
  { example: "=COUNTA(A2:A10)", description: "How many cells are not empty" },
  { example: "=ROUND(B2, 1)", description: "Rounds to the given number of decimals" },
  { example: '=IF(B2>10, "High", "OK")', description: "One value when true, another when false" },
  { example: '=COUNTIF(C2:C10, "Ready")', description: "How many cells match a condition" },
  { example: '=SUMIF(C2:C10, "Fuel", B2:B10)', description: "Sum of rows that match a condition" },
  {
    example: '=AVERAGEIF(C2:C10, ">0")',
    description: "Average of the cells that match a condition",
  },
  { example: "=IFERROR(B2/C2, 0)", description: "A fallback value instead of an error" },
  { example: '=A2&" "&B2', description: "Joins text together" },
  { example: "=TODAY()", description: "Today's date; NOW() adds the time" },
];

/** How to write formulas, and how one reads cells from another table on the view. */
export const ReferenceHelp = ({
  opened,
  onClose,
  sheetName,
  referencesDisabled = false,
}: ReferenceHelpProps) => {
  const widgets = useDashboardWidgets();
  const directory = referenceDirectory(widgets);
  const self = sheetName.toLocaleLowerCase();
  const tables = [...directory.byName.entries()]
    .filter(([key]) => key !== self)
    .map(([key, target]) => ({ key, target }))
    .sort((a, b) => a.key.localeCompare(b.key));

  return (
    <Modal opened={opened} onClose={onClose} title="Formula help" size="lg">
      <Stack gap="md">
        <Text fz="sm">
          A formula starts with <Code>=</Code>. It can use numbers, cells such as <Code>B2</Code>,
          ranges such as <Code>B2:B10</Code>, the operators <Code>+</Code> <Code>-</Code>{" "}
          <Code>*</Code> <Code>/</Code> <Code>^</Code>, comparisons such as <Code>&gt;</Code>{" "}
          <Code>&lt;=</Code> <Code>&lt;&gt;</Code>, and functions. Function names are not
          case-sensitive.
        </Text>

        <div>
          <Title order={6} mb={4}>
            Common functions
          </Title>
          <Table withTableBorder fz="sm" verticalSpacing={4}>
            <Table.Tbody>
              {BASIC_FUNCTIONS.map(({ example, description }) => (
                <Table.Tr key={example}>
                  <Table.Td>
                    <Code>{example}</Code>
                  </Table.Td>
                  <Table.Td>{description}</Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
          <Text fz="xs" c="dimmed" mt={4}>
            Typing <Code>=</Code> and the start of a name in a cell lists every available function
            with its arguments.
          </Text>
        </div>

        <Title order={5} mt="xs">
          Referring to other tables
        </Title>
        {referencesDisabled && (
          <Alert color="warning" variant="light" p="xs">
            <Text fz="sm">
              Turned off for this table in its settings: its formulas do not read other tables, and
              other tables cannot read this one. A formula that names a table shows an error.
            </Text>
          </Alert>
        )}
        <Text fz="sm">
          A formula can read cells from another table on this view, the way a spreadsheet reads
          another sheet: write the table's name, an exclamation mark, then the cell or range.
        </Text>

        <Table withTableBorder fz="sm" verticalSpacing={4}>
          <Table.Tbody>
            <Table.Tr>
              <Table.Td>
                <Code>=Stock!B3</Code>
              </Table.Td>
              <Table.Td>Cell B3 of the table named Stock</Table.Td>
            </Table.Tr>
            <Table.Tr>
              <Table.Td>
                <Code>=SUM(Stock!C2:C20)</Code>
              </Table.Td>
              <Table.Td>A range inside a function</Table.Td>
            </Table.Tr>
            <Table.Tr>
              <Table.Td>
                <Code>='Fuel log'!A1</Code>
              </Table.Td>
              <Table.Td>A name with spaces or punctuation goes in single quotes</Table.Td>
            </Table.Tr>
            <Table.Tr>
              <Table.Td>
                <Code>=B2*Prices!B2</Code>
              </Table.Td>
              <Table.Td>Cells of this table need no name</Table.Td>
            </Table.Tr>
          </Table.Tbody>
        </Table>

        <div>
          <Title order={6} mb={4}>
            Rules
          </Title>
          <List fz="sm" spacing={4}>
            <List.Item>
              A table's name is its title, or its <b>Reference name</b> from Settings when one is
              set. Upper and lower case do not matter.
            </List.Item>
            <List.Item>
              Use single quotes when the name has spaces or characters other than letters, digits,{" "}
              <Code>_</Code> and <Code>.</Code>, or when it looks like a cell address (
              <Code>'AB12'!A1</Code>). A quote inside the name is written twice.
            </List.Item>
            <List.Item>
              Only tables on this same view can be referred to, including tables inside tabs. Two
              tables with the same name cannot be told apart, so neither one resolves.
            </List.Item>
            <List.Item>
              The result updates when the other table changes. One table can reach at most{" "}
              {MAX_REFERENCED_TABLES} other tables, counting tables that those refer to.
            </List.Item>
            <List.Item>
              A name that does not match exactly one table shows an error instead of a value.
            </List.Item>
          </List>
        </div>

        <div>
          <Title order={6} mb={4}>
            Tables on this view
          </Title>
          {sheetName && !referencesDisabled && (
            <Text fz="sm" mb={4}>
              Others refer to this table as <Code>={formulaSheetName(sheetName)}!A1</Code>.
            </Text>
          )}
          {tables.length === 0 ? (
            <Text fz="sm" c="dimmed">
              No other named tables on this view yet.
            </Text>
          ) : (
            <List fz="sm" spacing={4}>
              {tables.map(({ key, target }) =>
                target === "ambiguous" ? (
                  <List.Item key={key}>
                    <Text span fz="sm" c="red">
                      {key}: more than one table has this name
                    </Text>
                  </List.Item>
                ) : (
                  <List.Item key={key}>
                    <Code>={formulaSheetName(target.name)}!A1</Code>
                  </List.Item>
                ),
              )}
            </List>
          )}
        </div>
      </Stack>
    </Modal>
  );
};
