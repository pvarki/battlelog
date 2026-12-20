import {
  ActionIcon,
  Button,
  Group,
  SegmentedControl,
  Text,
  TextInput,
  Tooltip,
} from "@mantine/core";
import { IconArrowDown, IconArrowUp, IconDownload, IconPlus } from "@tabler/icons-react";
import { SectionHeading } from "../../components/SectionHeading.tsx";
import { editEvent } from "../commands.ts";
import type { CotEvent, TakItem } from "../cot.ts";
import { download } from "../download.ts";
import {
  insertCheckpoint,
  moveCheckpoint,
  renameCheckpoint,
  reverseRoute,
  type Route,
  ROUTE_DIRECTIONS,
  ROUTE_METHODS,
  routeOf,
  routeToGpx,
  routeToKml,
  setRouteAttr,
} from "../drawing/route.ts";
import { labelOf } from "../items.ts";
import { useUnits } from "../settings.ts";
import { formatBearingIn, formatRange } from "../units.ts";

const EXPORTS = {
  gpx: {
    type: "application/gpx+xml",
    build: (item: TakItem, route: Route) => routeToGpx(labelOf(item), route),
  },
  kml: {
    type: "application/vnd.google-earth.kml+xml",
    build: (item: TakItem, route: Route) => routeToKml(item, labelOf(item), route),
  },
};

/** ATAK's route details: method, direction, the checkpoints with their legs, and export. */
export const RouteSection = ({
  item,
  readOnly,
  onSubmit,
}: {
  item: TakItem;
  readOnly: boolean;
  onSubmit: (event: CotEvent) => void;
}) => {
  const units = useUnits();
  const route = routeOf(item);
  if (!route) return null;
  const edit = (change: (detail: Element) => void) => onSubmit(editEvent(item, change));
  const colour = item.stroke?.color ?? "var(--mantine-color-accent-6)";
  const exportAs = (format: keyof typeof EXPORTS) =>
    download(
      new Blob([EXPORTS[format].build(item, route)], { type: EXPORTS[format].type }),
      `${labelOf(item)}.${format}`,
    );
  const last = route.checkpoints.length - 1;

  return (
    <div className="tak-route">
      <SegmentedControl
        size="xs"
        fullWidth
        aria-label="Method"
        disabled={readOnly}
        value={route.method}
        data={[...ROUTE_METHODS]}
        onChange={(value) => edit((d) => setRouteAttr(d, "method", value as Route["method"]))}
      />
      <SegmentedControl
        size="xs"
        fullWidth
        aria-label="Direction"
        disabled={readOnly}
        value={route.direction}
        data={[...ROUTE_DIRECTIONS]}
        onChange={(value) => edit((d) => setRouteAttr(d, "direction", value as Route["direction"]))}
      />
      <Group justify="space-between" wrap="nowrap">
        <SectionHeading>Checkpoints</SectionHeading>
        {!readOnly && route.points.length > 1 && (
          <Button size="compact-xs" variant="subtle" onClick={() => edit(reverseRoute)}>
            Reverse
          </Button>
        )}
      </Group>
      {route.checkpoints.length === 0 ? (
        <Text fz="xs" c="dimmed">
          No named checkpoints: the route is only control points.
        </Text>
      ) : (
        <ol className="tak-route-checkpoints">
          {route.checkpoints.map((c, i) => (
            <li key={c.uid} className="tak-route-checkpoint">
              <span className="tak-route-number" style={{ background: colour }}>
                {i + 1}
              </span>
              <div style={{ minWidth: 0, flex: 1 }}>
                {readOnly ? (
                  <Text fz="sm" truncate>
                    {c.name}
                  </Text>
                ) : (
                  <TextInput
                    // A new key per saved name resets the field when the route changes under it.
                    key={c.name}
                    size="xs"
                    variant="unstyled"
                    styles={{ input: { backgroundColor: "var(--tak-route-name-bg, transparent)" } }}
                    aria-label={`Checkpoint ${i + 1} name`}
                    defaultValue={c.name}
                    onBlur={(e) => {
                      const name = e.currentTarget.value.trim();
                      if (name && name !== c.name) edit((d) => renameCheckpoint(d, c.uid, name));
                      else e.currentTarget.value = c.name;
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") e.currentTarget.blur();
                    }}
                  />
                )}
                <Text fz="xs" c="dimmed" className="tak-mono">
                  {c.bearing === undefined
                    ? "start"
                    : `${formatRange(c.leg, units.distance)} · ${formatBearingIn(c.bearing, units, c.position)}`}
                </Text>
              </div>
              <Text fz="xs" className="tak-mono">
                {formatRange(c.total, units.distance)}
              </Text>
              {!readOnly && (
                <Group gap={0} wrap="nowrap">
                  <ActionIcon
                    variant="subtle"
                    color="gray"
                    aria-label={`Move ${c.name} up`}
                    disabled={i === 0}
                    onClick={() => edit((d) => moveCheckpoint(d, c.uid, -1))}
                  >
                    <IconArrowUp size={16} />
                  </ActionIcon>
                  <ActionIcon
                    variant="subtle"
                    color="gray"
                    aria-label={`Move ${c.name} down`}
                    disabled={i === last}
                    onClick={() => edit((d) => moveCheckpoint(d, c.uid, 1))}
                  >
                    <IconArrowDown size={16} />
                  </ActionIcon>
                  <Tooltip label="Add a checkpoint after this one">
                    <ActionIcon
                      variant="subtle"
                      color="gray"
                      aria-label={`Add a checkpoint after ${c.name}`}
                      disabled={c.index === route.points.length - 1}
                      onClick={() => edit((d) => insertCheckpoint(d, c.uid))}
                    >
                      <IconPlus size={16} />
                    </ActionIcon>
                  </Tooltip>
                </Group>
              )}
            </li>
          ))}
        </ol>
      )}
      <Text fz="xs" c="dimmed" role="note">
        A route is a line you draw. BattleOps does not calculate roads or give turn-by-turn
        guidance.
      </Text>
      <Group gap="xs">
        <Button
          size="xs"
          variant="default"
          leftSection={<IconDownload size={14} />}
          onClick={() => exportAs("gpx")}
        >
          Export GPX
        </Button>
        <Button
          size="xs"
          variant="default"
          leftSection={<IconDownload size={14} />}
          onClick={() => exportAs("kml")}
        >
          Export KML
        </Button>
      </Group>
    </div>
  );
};
