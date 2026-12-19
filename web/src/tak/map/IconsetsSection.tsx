import { ActionIcon, Button, FileButton, Group, Stack, Text } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconTrash, IconUpload } from "@tabler/icons-react";
import { t } from "../../i18n/index.ts";
import { importIconset, removeIconset, useIconsets } from "./iconsets.ts";

/** ATAK icon sets imported into this browser, for markers that use their icons. */
export const IconsetsSection = () => {
  const { sets } = useIconsets();

  const importFile = (file: File | null) =>
    file &&
    importIconset(file).then(
      (iconset) =>
        notifications.show({
          color: "success",
          message: `Icon set ${iconset.name} imported: ${iconset.icons.length} icons`,
        }),
      (err) =>
        notifications.show({
          color: "danger",
          title: t("tak.map.couldnTImportIconSet"),
          message: err instanceof Error ? err.message : String(err),
        }),
    );

  return (
    <Stack gap={6}>
      {sets.length === 0 && (
        <Text fz="xs" c="dimmed">
          {t("tak.map.markersPlacedWithAtakIcon")}
        </Text>
      )}
      {sets.map((set) => (
        <Group key={set.uid} className="tak-row" gap="xs" wrap="nowrap">
          <Text fz="sm" style={{ flex: 1 }} truncate title={set.uid}>
            {set.name}
          </Text>
          <Text fz="xs" c="dimmed">
            {t("tak.map.iconCount", { count: set.icons.length })}
          </Text>
          <ActionIcon
            variant="subtle"
            color="gray"
            size="sm"
            aria-label={t("tak.map.removeIconSet", { name: set.name })}
            onClick={() => void removeIconset(set.uid)}
          >
            <IconTrash size={16} />
          </ActionIcon>
        </Group>
      ))}
      <Group>
        <FileButton accept=".zip,application/zip" onChange={importFile}>
          {(p) => (
            <Button {...p} size="xs" variant="default" leftSection={<IconUpload size={14} />}>
              {t("tak.map.importIconSet")}
            </Button>
          )}
        </FileButton>
      </Group>
    </Stack>
  );
};
