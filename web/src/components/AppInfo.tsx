import { Group, Text } from "@mantine/core";
import { version } from "../../package.json";

export const AppInfo = ({ size }: { size: 52 | 92 }) => (
  <Group gap="sm" wrap="nowrap">
    <img src="/battleops.svg" alt="BattleOps" width={size} height={size} />
    <Text size="sm">Version {version}</Text>
  </Group>
);
