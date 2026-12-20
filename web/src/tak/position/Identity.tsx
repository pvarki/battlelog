import "../tak.css";
import { Chip, ColorSwatch, Group, Text, Tooltip } from "@mantine/core";
import { IconCheck } from "@tabler/icons-react";
import { TEAM_COLOR } from "../items.ts";
import type { MapSettings } from "../settings.ts";
import { ROLES } from "./self-sa.ts";

/** Callsign, team colour and role: ATAK's My Callsign, Team and Role preferences. */
export const Identity = ({ settings }: { settings: MapSettings }) => (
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
