import { Checkbox, Group, Stack, Table, Text } from "@mantine/core";
import { useStoredSetting } from "../../stored-setting.ts";
import {
  DEFAULT_NOTICE_KINDS,
  KIND_LABELS,
  NOTICE_KINDS_KEY,
  type NoticeKinds,
  readNoticeKinds,
} from "./kinds.ts";
import { NOTICE_SOURCES } from "./notices.ts";

/** Per kind of notice: whether it pops up and whether it sounds. Updates lists every kind. */
export const NoticeKindsSection = () => {
  const [stored, setStored] = useStoredSetting<NoticeKinds>({
    key: NOTICE_KINDS_KEY,
    defaultValue: DEFAULT_NOTICE_KINDS,
  });
  const kinds = readNoticeKinds(JSON.stringify(stored));
  const toggle = (source: keyof NoticeKinds, what: "shown" | "sound") =>
    setStored({ ...kinds, [source]: { ...kinds[source], [what]: !kinds[source][what] } });

  return (
    <Stack gap="xs">
      <Table className="tak-notice-kinds" withRowBorders={false} verticalSpacing={4}>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Kind</Table.Th>
            <Table.Th ta="center">Show</Table.Th>
            <Table.Th ta="center">Sound</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {NOTICE_SOURCES.map((source) => (
            <Table.Tr key={source}>
              <Table.Td>
                <Text fz="sm">{KIND_LABELS[source].label}</Text>
                <Text fz="xs" c="dimmed">
                  {KIND_LABELS[source].hint}
                </Text>
              </Table.Td>
              {(["shown", "sound"] as const).map((what) => (
                <Table.Td key={what}>
                  <Group justify="center">
                    <Checkbox
                      size="xs"
                      aria-label={`${what === "shown" ? "Show" : "Sound"}: ${KIND_LABELS[source].label}`}
                      checked={kinds[source][what]}
                      onChange={() => toggle(source, what)}
                    />
                  </Group>
                </Table.Td>
              ))}
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
      <Text fz="xs" c="dimmed">
        Shown kinds pop up for 8 s; every kind stays in Updates until handled. Emergencies always
        show their banner.
      </Text>
    </Stack>
  );
};
