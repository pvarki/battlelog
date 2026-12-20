import { Group, Text } from "@mantine/core";
import { version } from "../../package.json";

export const AppInfo = ({ size }: { size: 52 | 92 }) => (
  <Group gap="sm" wrap="nowrap">
    <img src="/battlelog.svg" alt="BattleLog" width={size} height={size} />
    <Text size="sm">Version {version}</Text>
  </Group>
);
