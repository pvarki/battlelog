import {
  ActionIcon,
  Button,
  Chip,
  CloseButton,
  ColorSwatch,
  CopyButton,
  Group,
  Switch,
  Text,
  Tooltip,
  UnstyledButton,
} from "@mantine/core";
import {
  IconAlertTriangle,
  IconCheck,
  IconCopy,
  IconCrosshair,
  IconCurrentLocation,
  IconCurrentLocationOff,
  IconGauge,
  IconHandFinger,
  IconMountain,
  IconNavigation,
  IconTarget,
} from "@tabler/icons-react";
import { useState } from "react";
import { useNow } from "../../use-now.ts";
import { type CoordFormat, formatCoord } from "../coords.ts";
import { TEAM_COLOR, teamColor } from "../items.ts";
import type { MapSettings } from "../settings.ts";
import { formatBearingIn } from "../units.ts";
import { fixValues, positionSource } from "./own-position.ts";
import { type Fix, IDLE_INTERVAL_MS, ROLES } from "./self-sa.ts";

type Props = {
  settings: MapSettings;
  callsign: string | null | undefined;
  /** Why sharing is unavailable, or undefined when it is. */
  shareReason: string | undefined;
  error: string | undefined;
  gpsFix: Fix | undefined;
  manualFix: Fix | undefined;
  lastFixAt: number | undefined;
  coordFormat: CoordFormat;
  /** Starts placing the position with a map click. */
  onPlace: () => void;
  /** Drops a manual position and asks the device again. */
  onUseGps: () => void;
  onCentre: () => void;
  onClose: () => void;
};

const SOURCE_COLOR = { gps: "success.4", manual: "warning.4", none: "danger.4" } as const;
const SOURCE_ICON = {
  gps: IconCurrentLocation,
  manual: IconHandFinger,
  none: IconCurrentLocationOff,
} as const;

const Tile = ({ icon, value, label }: { icon: React.ReactNode; value: string; label: string }) => (
  <div className="tak-tile">
    {icon}
    <Text fz="sm" fw={700} truncate>
      {value}
    </Text>
    <Text fz="xs" c="dimmed" truncate>
      {label}
    </Text>
  </div>
);

/** Callsign, team colour and role: ATAK's My Callsign, Team and Role preferences. */
const Identity = ({ settings }: { settings: MapSettings }) => (
  <div className="tak-own-identity">
    <Text fz="xs" fw={600}>
      Team
    </Text>
    <Group gap={6} role="radiogroup" aria-label="Team">
      {Object.entries(TEAM_COLOR).map(([team, color]) => (
        <Tooltip key={team} label={team} withArrow>
          <ColorSwatch
            component="button"
            type="button"
            role="radio"
            aria-checked={settings.team === team}
            aria-label={team}
            color={color}
            size={22}
            className="tak-own-swatch"
            onClick={() => settings.setTeam(team)}
          >
            {settings.team === team && <IconCheck size={12} color="#000" />}
          </ColorSwatch>
        </Tooltip>
      ))}
    </Group>
    <Text fz="xs" fw={600}>
      Role
    </Text>
    <Chip.Group value={settings.role} onChange={(role) => settings.setRole(role as string)}>
      <Group gap={4}>
        {ROLES.map((role) => (
          <Chip key={role} value={role} size="xs" variant="outline">
            {role}
          </Chip>
        ))}
      </Group>
    </Chip.Group>
    <Text fz="xs" c="dimmed">
      Your callsign comes from your certificate.
    </Text>
  </div>
);

/** One card for who and where I am, as ATAK spreads over its self marker, bottom bar and settings. */
export const OwnPositionPanel = ({
  settings,
  callsign,
  shareReason,
  error,
  gpsFix,
  manualFix,
  lastFixAt,
  coordFormat,
  onPlace,
  onUseGps,
  onCentre,
  onClose,
}: Props) => {
  const [editing, setEditing] = useState(false);
  const now = useNow(1000);
  const fix = gpsFix ?? manualFix;
  const source = positionSource(gpsFix, manualFix, lastFixAt, now);
  const SourceIcon = SOURCE_ICON[source.kind];
  const values = fixValues(fix, (course) =>
    fix ? formatBearingIn(course, settings.units, fix.position) : "",
  );
  const sharing = settings.sharePosition && !shareReason;
  const coordinate = fix && formatCoord(fix.position, coordFormat);

  return (
    <section className="tak-map-prompt tak-own-card" aria-label="My position">
      <Group gap="xs" wrap="nowrap" justify="space-between">
        <Group gap={6} wrap="nowrap">
          <IconTarget size={16} color="var(--mantine-color-accent-4)" />
          <Text fz="sm" fw={600}>
            My position
          </Text>
        </Group>
        <CloseButton size="sm" title="Close My position" onClick={onClose} />
      </Group>

      <Group gap="sm" wrap="nowrap">
        <span className="tak-own-dot" style={{ background: teamColor(settings.team) }} />
        <div className="tak-own-who">
          <Text fz="md" fw={700} truncate>
            {callsign || "No callsign"}
          </Text>
          <Text fz="xs" c="dimmed" truncate>
            {settings.team} · {settings.role}
          </Text>
        </div>
        <Button
          variant="subtle"
          size="compact-xs"
          ml="auto"
          aria-expanded={editing}
          onClick={() => setEditing(!editing)}
        >
          {editing ? "Done" : "Edit"}
        </Button>
      </Group>
      {editing && <Identity settings={settings} />}

      <Text fz="sm" fw={600} c={SOURCE_COLOR[source.kind]} role="status">
        <SourceIcon size={14} style={{ verticalAlign: "-2px", marginRight: 6 }} />
        {source.text}
      </Text>
      {error && !gpsFix && (
        <Text fz="xs" c="warning.4">
          <IconAlertTriangle size={12} style={{ verticalAlign: "-1px", marginRight: 4 }} />
          {error}
        </Text>
      )}

      {fix && coordinate && (
        <div>
          <Text fz="xs" c="dimmed">
            Position
          </Text>
          <CopyButton value={coordinate}>
            {({ copied, copy }) => (
              <UnstyledButton
                onClick={copy}
                className="tak-copy"
                title={copied ? "Copied" : "Copy coordinate"}
                aria-label={`Copy coordinate ${coordinate}`}
              >
                <span className="tak-mono">{coordinate}</span>
                {copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
              </UnstyledButton>
            )}
          </CopyButton>
          <Text fz="xs" c="dimmed" className="tak-mono">
            {formatCoord(fix.position, coordFormat === "dd" ? "mgrs" : "dd")}
          </Text>
        </div>
      )}

      <div className="tak-tiles">
        <Tile icon={<IconMountain size={14} />} value={values.elevation} label="Elevation" />
        <Tile icon={<IconNavigation size={14} />} value={values.heading} label="Heading" />
        <Tile icon={<IconGauge size={14} />} value={values.speed} label="Speed" />
        <Tile icon={<IconTarget size={14} />} value={values.accuracy} label="Accuracy" />
      </div>

      <div className="tak-own-switches">
        <Switch
          size="sm"
          labelPosition="left"
          label="Share my position"
          description={shareReason ?? `Every ${IDLE_INTERVAL_MS / 1000} s to TAK: everyone`}
          checked={sharing}
          disabled={!!shareReason}
          onChange={(e) => settings.setSharePosition(e.currentTarget.checked)}
        />
        <Switch
          size="sm"
          labelPosition="left"
          label="Hide my position"
          description="Others see me disappear; I still see them"
          checked={sharing && settings.hidePosition}
          disabled={!sharing}
          onChange={(e) => settings.setHidePosition(e.currentTarget.checked)}
        />
      </div>

      <Group gap="xs" wrap="nowrap">
        <Button
          variant={source.kind === "none" ? "filled" : "default"}
          size="xs"
          leftSection={<IconHandFinger size={14} />}
          onClick={onPlace}
        >
          Set manually
        </Button>
        <Button
          variant="default"
          size="xs"
          leftSection={<IconCurrentLocation size={14} />}
          onClick={onUseGps}
          disabled={!!gpsFix}
        >
          {gpsFix || manualFix ? "Use GPS" : "Try GPS again"}
        </Button>
        <Tooltip label="Centre the map on me" withArrow>
          <ActionIcon
            variant="subtle"
            color="gray"
            aria-label="Centre the map on me"
            onClick={onCentre}
            disabled={!fix}
            ml="auto"
          >
            <IconCrosshair size={16} />
          </ActionIcon>
        </Tooltip>
      </Group>
    </section>
  );
};
