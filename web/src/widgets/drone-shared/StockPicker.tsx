import { Input, NumberInput, Table, Text } from "@mantine/core";
import { NAME_WARNING } from "./model.ts";
import { badDroneName, STOCK_TITLES, type StockLine } from "./stock.ts";

/** The team's stock with what is free, and an amount to take of each; all may stay empty. */
export const StockPicker = ({
  team,
  lines,
  amounts,
  errors,
  onChange,
}: {
  team: string;
  lines: StockLine[];
  amounts: Record<string, string | number>;
  errors: Record<string, string>;
  onChange: (eventId: string, value: string | number) => void;
}) => (
  <Input.Wrapper label="Kalusto" error={errors.kalusto}>
    {!lines.length ? (
      <Text fz="sm" c="dimmed">
        Tiimillä {team} ei ole kalustoa. Tehtävän voi lentää ilman sitä.
      </Text>
    ) : (
      <Table fz="sm" verticalSpacing={2} horizontalSpacing="xs">
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Nimike</Table.Th>
            <Table.Th ta="right">Vapaana</Table.Th>
            <Table.Th w={110}>Määrä</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {lines.map((l) => (
            <Table.Tr key={l.eventId}>
              <Table.Td>
                <Text span fz="sm" c="gray.0">
                  {l.label}
                </Text>{" "}
                <Text span fz="xs" c="dimmed">
                  {STOCK_TITLES[l.tyyppi]}
                </Text>
                {badDroneName(l) && (
                  <Text fz="xs" c="warning.4">
                    {NAME_WARNING}
                  </Text>
                )}
              </Table.Td>
              <Table.Td ta="right" style={{ fontVariantNumeric: "tabular-nums" }}>
                {l.free} / {l.count}
              </Table.Td>
              <Table.Td>
                <NumberInput
                  size="xs"
                  aria-label={`Määrä: ${l.label}`}
                  min={0}
                  allowDecimal={false}
                  allowNegative={false}
                  clampBehavior="none"
                  placeholder="0"
                  value={amounts[l.eventId] ?? ""}
                  error={errors[l.eventId]}
                  onChange={(v) => onChange(l.eventId, v)}
                />
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    )}
  </Input.Wrapper>
);
