import { Alert, Code, List, Modal, Stack, Table, Text, Title } from "@mantine/core";
import { useDashboardWidgets } from "../../dashboard/DashboardWidgetsContext.ts";
import { t, tx } from "../../i18n/index.ts";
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
  { example: "=SUM(B2:B10)", description: t("formula.fn.sum") },
  { example: "=AVERAGE(B2:B10)", description: t("formula.fn.average") },
  { example: "=MIN(B2:B10)", description: t("formula.fn.min") },
  { example: "=MAX(B2:B10)", description: t("formula.fn.max") },
  { example: "=COUNT(B2:B10)", description: t("formula.fn.count") },
  { example: "=COUNTA(A2:A10)", description: t("formula.fn.counta") },
  { example: "=ROUND(B2, 1)", description: t("formula.fn.round") },
  { example: '=IF(B2>10, "High", "OK")', description: t("formula.fn.if") },
  { example: '=COUNTIF(C2:C10, "Ready")', description: t("formula.fn.countif") },
  { example: '=SUMIF(C2:C10, "Fuel", B2:B10)', description: t("formula.fn.sumif") },
  { example: '=AVERAGEIF(C2:C10, ">0")', description: t("formula.fn.averageif") },
  { example: "=IFERROR(B2/C2, 0)", description: t("formula.fn.iferror") },
  { example: '=A2&" "&B2', description: t("formula.fn.concat") },
  { example: "=TODAY()", description: t("formula.fn.today") },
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
    <Modal opened={opened} onClose={onClose} title={t("formula.help")} size="lg">
      <Stack gap="md">
        <Text fz="sm">
          {tx("formula.intro", {
            eq: <Code>=</Code>,
            cell: <Code>B2</Code>,
            range: <Code>B2:B10</Code>,
            ops: (
              <>
                <Code>+</Code> <Code>-</Code> <Code>*</Code> <Code>/</Code> <Code>^</Code>
              </>
            ),
            cmps: (
              <>
                <Code>&gt;</Code> <Code>&lt;=</Code> <Code>&lt;&gt;</Code>
              </>
            ),
          })}
        </Text>

        <div>
          <Title order={6} mb={4}>
            {t("formula.commonFunctions")}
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
            {tx("formula.autocomplete", { eq: <Code>=</Code> })}
          </Text>
        </div>

        <Title order={5} mt="xs">
          {t("formula.otherTables")}
        </Title>
        {referencesDisabled && (
          <Alert color="warning" variant="light" p="xs">
            <Text fz="sm">{t("formula.referencesOff")}</Text>
          </Alert>
        )}
        <Text fz="sm">{t("formula.otherTablesIntro")}</Text>

        <Table withTableBorder fz="sm" verticalSpacing={4}>
          <Table.Tbody>
            <Table.Tr>
              <Table.Td>
                <Code>=Stock!B3</Code>
              </Table.Td>
              <Table.Td>{t("formula.exampleCell")}</Table.Td>
            </Table.Tr>
            <Table.Tr>
              <Table.Td>
                <Code>=SUM(Stock!C2:C20)</Code>
              </Table.Td>
              <Table.Td>{t("formula.exampleRange")}</Table.Td>
            </Table.Tr>
            <Table.Tr>
              <Table.Td>
                <Code>='Fuel log'!A1</Code>
              </Table.Td>
              <Table.Td>{t("formula.exampleQuoted")}</Table.Td>
            </Table.Tr>
            <Table.Tr>
              <Table.Td>
                <Code>=B2*Prices!B2</Code>
              </Table.Td>
              <Table.Td>{t("formula.exampleSelf")}</Table.Td>
            </Table.Tr>
          </Table.Tbody>
        </Table>

        <div>
          <Title order={6} mb={4}>
            {t("formula.rules")}
          </Title>
          <List fz="sm" spacing={4}>
            <List.Item>
              {tx("formula.ruleName", { referenceName: <b>{t("table.referenceName")}</b> })}
            </List.Item>
            <List.Item>
              {tx("formula.ruleQuotes", {
                underscore: <Code>_</Code>,
                dot: <Code>.</Code>,
                example: <Code>'AB12'!A1</Code>,
              })}
            </List.Item>
            <List.Item>{t("formula.ruleScope")}</List.Item>
            <List.Item>{t("formula.ruleUpdates", { max: MAX_REFERENCED_TABLES })}</List.Item>
            <List.Item>{t("formula.ruleError")}</List.Item>
          </List>
        </div>

        <div>
          <Title order={6} mb={4}>
            {t("formula.tablesOnView")}
          </Title>
          {sheetName && !referencesDisabled && (
            <Text fz="sm" mb={4}>
              {tx("formula.selfReference", {
                reference: <Code>={formulaSheetName(sheetName)}!A1</Code>,
              })}
            </Text>
          )}
          {tables.length === 0 ? (
            <Text fz="sm" c="dimmed">
              {t("formula.noTables")}
            </Text>
          ) : (
            <List fz="sm" spacing={4}>
              {tables.map(({ key, target }) =>
                target === "ambiguous" ? (
                  <List.Item key={key}>
                    <Text span fz="sm" c="red">
                      {t("formula.ambiguous", { name: key })}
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
