import { Button, Group, Switch, Table, Text, Tooltip } from "@mantine/core";
import type { Map as MapLibreMap } from "maplibre-gl";
import type { Position } from "../cot.ts";
import { area } from "../geo.ts";
import { type Cursor, useCursor } from "../map/cursor.ts";
import { ElevationProfile } from "../map/ElevationProfile.tsx";
import type { Dem } from "../map/terrain.ts";
import { useUnits } from "../settings.ts";
import { formatBearingIn, formatRange } from "../units.ts";
import { formatArea, legsOf, perimeter, totalDistance } from "./measure.ts";

type Props = {
  dem?: Dem;
  map?: MapLibreMap;
  points: Position[];
  /** Measuring the area the points enclose instead of the distance along them. */
  closed: boolean;
  onClosedChange: (closed: boolean) => void;
  cursor: Cursor;
  onClear: () => void;
  /** Hands two points to the R&B line card, which keeps or sends it. */
  onRab: () => void;
};

/** Each leg's distance and bearing, the total or the enclosed area, and the leg to the cursor. */
export const MeasurePanel = ({
  dem,
  map,
  points,
  closed,
  onClosedChange,
  cursor: pointer,
  onClear,
  onRab,
}: Props) => {
  const cursor = useCursor(pointer);
  const units = useUnits();
  const legs = legsOf(points);
  const [next] = cursor && points.length ? legsOf([points.at(-1) as Position, cursor]) : [];
  const rabReason = points.length === 2 ? undefined : "An R&B line has two points";

  const areaSwitch = (
    <Switch
      size="xs"
      label="Area"
      checked={closed}
      onChange={(e) => onClosedChange(e.currentTarget.checked)}
    />
  );

  if (points.length === 0)
    return (
      <Group gap={4} justify="space-between" wrap="nowrap" px={6} pt={2}>
        <Text fz="xs" c="dimmed">
          {closed
            ? "Click the corners of an area to measure it."
            : "Click points on the map to measure distance and bearing."}
        </Text>
        {areaSwitch}
      </Group>
    );

  return (
    <div>
      {dem && map && !closed && points.length >= 2 && (
        <ElevationProfile dem={dem} map={map} points={points} />
      )}
      <Table fz="xs" className="tak-mono" verticalSpacing={2} horizontalSpacing={6}>
        <Table.Tbody>
          {legs.map((leg, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: legs are positional and only appended.
            <Table.Tr key={i}>
              <Table.Td>{i + 1}</Table.Td>
              <Table.Td>{formatRange(leg.distance, units.distance)}</Table.Td>
              <Table.Td>{formatBearingIn(leg.bearing, units, leg.from)}</Table.Td>
            </Table.Tr>
          ))}
          {next && (
            <Table.Tr c="dimmed">
              <Table.Td>→</Table.Td>
              <Table.Td>{formatRange(next.distance, units.distance)}</Table.Td>
              <Table.Td>{formatBearingIn(next.bearing, units, next.from)}</Table.Td>
            </Table.Tr>
          )}
          {!closed && legs.length > 1 && (
            <Table.Tr fw={600}>
              <Table.Td>Σ</Table.Td>
              <Table.Td colSpan={2}>{formatRange(totalDistance(legs), units.distance)}</Table.Td>
            </Table.Tr>
          )}
          {closed && points.length >= 3 && (
            <>
              <Table.Tr fw={600}>
                <Table.Td>Area</Table.Td>
                <Table.Td colSpan={2}>{formatArea(area(points))}</Table.Td>
              </Table.Tr>
              <Table.Tr fw={600}>
                <Table.Td>Perimeter</Table.Td>
                <Table.Td colSpan={2}>{formatRange(perimeter(points), units.distance)}</Table.Td>
              </Table.Tr>
            </>
          )}
        </Table.Tbody>
      </Table>
      <Group gap={4} justify="flex-end" pt={4}>
        {areaSwitch}
        <Button size="compact-xs" variant="subtle" color="gray" onClick={onClear}>
          Clear
        </Button>
        <Tooltip label={rabReason} disabled={!rabReason} withArrow>
          <Button size="compact-xs" variant="light" disabled={!!rabReason} onClick={onRab}>
            R&amp;B line
          </Button>
        </Tooltip>
      </Group>
    </div>
  );
};
