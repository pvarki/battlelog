import { Input, NumberInput, Table, Text } from "@mantine/core";
import { type Allocation, STOCK_TITLES } from "./stock.ts";

/**
 * Menetetty kalusto: per item the task took, how many were lost (0 to the
 * amount taken). The amounts are taken off the team's stock when the report
 * or the cancel is saved.
 */
export const LossPicker = ({
  kit,
  amounts,
  errors,
  disabled,
  onChange,
}: {
  kit: Allocation[];
  amounts: Record<string, string | number>;
  errors: Record<string, string>;
  disabled?: boolean;
  onChange: (eventId: string, value: string | number) => void;
}) => (
  <Input.Wrapper
    label="Menetetty kalusto"
    description="Vähennetään tiimin kalustosta, kun tallennat."
  >
    <Table fz="sm" verticalSpacing={2} horizontalSpacing="xs">
      <Table.Thead>
        <Table.Tr>
          <Table.Th>Nimike</Table.Th>
          <Table.Th ta="right">Otettu</Table.Th>
          <Table.Th w={110}>Menetetty</Table.Th>
        </Table.Tr>
      </Table.Thead>
      <Table.Tbody>
        {kit.map((a) => (
          <Table.Tr key={a.eventId}>
            <Table.Td>
              <Text span fz="sm" c="gray.0">
                {a.label}
              </Text>{" "}
              <Text span fz="xs" c="dimmed">
                {STOCK_TITLES[a.tyyppi]}
              </Text>
            </Table.Td>
            <Table.Td ta="right" style={{ fontVariantNumeric: "tabular-nums" }}>
              {a.maara}
            </Table.Td>
            <Table.Td>
              <NumberInput
                size="xs"
                aria-label={`Menetetty: ${a.label}`}
                min={0}
                max={a.maara}
                allowDecimal={false}
                allowNegative={false}
                clampBehavior="none"
                placeholder="0"
                disabled={disabled}
                value={amounts[a.eventId] ?? ""}
                error={errors[a.eventId]}
                onChange={(v) => onChange(a.eventId, v)}
              />
            </Table.Td>
          </Table.Tr>
        ))}
      </Table.Tbody>
    </Table>
  </Input.Wrapper>
);
