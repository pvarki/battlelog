import { Alert, Button, Group, Select, Stack, Switch, Text } from "@mantine/core";
import { IconAlertTriangle, IconMapPin } from "@tabler/icons-react";
import { type CoordFormat, formatCoord } from "../coords.ts";
import type { Position } from "../cot.ts";
import { TEAMS } from "../items.ts";
import type { MapSettings } from "../settings.ts";
import { ROLES } from "./self-sa.ts";

type Props = {
  settings: MapSettings;
  /** Why sharing is unavailable, or undefined when it is. */
  shareReason: string | undefined;
  error: string | undefined;
  /** Whether the device has a real fix: a manual position is only offered without one. */
  hasGps: boolean;
  manual: Position | undefined;
  coordFormat: CoordFormat;
  /** Starts placing the position with a map click. */
  onPlace: () => void;
  onClearManual: () => void;
};

/** Whether, and as whom, this browser reports its position to TAK. */
export const OwnPositionPanel = ({
  settings,
  shareReason,
  error,
  hasGps,
  manual,
  coordFormat,
  onPlace,
  onClearManual,
}: Props) => {
  const setOnMap = (
    <Button
      variant="default"
      size="xs"
      leftSection={<IconMapPin size={14} />}
      onClick={onPlace}
      style={{ alignSelf: "flex-start" }}
    >
      Set on map
    </Button>
  );
  return (
    <Stack gap={6}>
      <Switch
        size="sm"
        label="Share my position"
        description={
          shareReason ??
          "While on, everyone on TAK sees where you are, as with an ATAK device. Only this browser shares."
        }
        checked={settings.sharePosition && !shareReason}
        disabled={!!shareReason}
        onChange={(e) => settings.setSharePosition(e.currentTarget.checked)}
      />
      {settings.sharePosition && !shareReason && (
        <Group gap="xs" grow>
          <Select
            size="xs"
            label="Team"
            data={TEAMS}
            value={settings.team}
            onChange={(team) => team && settings.setTeam(team)}
            allowDeselect={false}
          />
          <Select
            size="xs"
            label="Role"
            data={ROLES}
            value={settings.role}
            onChange={(role) => role && settings.setRole(role)}
            allowDeselect={false}
          />
        </Group>
      )}
      {!hasGps && manual && (
        <Group gap="xs" wrap="nowrap">
          <Text fz="xs">Manual position</Text>
          <Text fz="xs" className="tak-mono" truncate>
            {formatCoord(manual, coordFormat)}
          </Text>
          <Button variant="default" size="xs" onClick={onPlace} ml="auto">
            Move
          </Button>
          <Button variant="default" size="xs" onClick={onClearManual}>
            Clear
          </Button>
        </Group>
      )}
      {error && (
        <Alert color="warning" variant="light" p={6} icon={<IconAlertTriangle size={16} />}>
          <Stack gap={6}>
            <Text fz="xs">Location unavailable: {error}</Text>
            {!manual && setOnMap}
          </Stack>
        </Alert>
      )}
      {!hasGps && !manual && !error && setOnMap}
    </Stack>
  );
};
