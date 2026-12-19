import { Alert, Button, Group, Modal, Stack, TagsInput, Text } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconTags } from "@tabler/icons-react";
import { useState } from "react";
import type { EventResponse } from "../api.ts";
import { updateImageTags } from "../events/image-events.ts";
import { t } from "../i18n/index.ts";
import { EventImage } from "./EventImage.tsx";

export function ImageTagEditor({
  event,
  onSaved,
}: {
  event: EventResponse;
  onSaved?: (updated: EventResponse) => void;
}) {
  // Keep the version the user opened even if the gallery receives a live update.
  const [base, setBase] = useState<EventResponse | null>(null);
  const [tags, setTags] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const save = async () => {
    if (!base) return;
    if (
      tags.length === (base.tags?.length ?? 0) &&
      tags.every((tag, i) => tag === base.tags?.[i])
    ) {
      setBase(null);
      return;
    }
    setSaving(true);
    setError("");
    try {
      const updated = await updateImageTags(base, tags);
      setBase(null);
      onSaved?.(updated);
      notifications.show({
        color: "success",
        message: t("components.imageTagEditor.imageTagsSaved"),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save tags");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Button
        size="compact-xs"
        variant="default"
        leftSection={<IconTags size={14} />}
        style={{ alignSelf: "flex-start" }}
        onClick={() => {
          setBase(event);
          setTags(event.tags ?? []);
          setError("");
        }}
      >
        {t("components.imageTagEditor.editTags")}
      </Button>
      {base && (
        <Modal
          opened
          title={t("components.imageTagEditor.editImageTags")}
          onClose={() => !saving && setBase(null)}
        >
          <Stack gap="sm">
            <Group gap="xs" wrap="nowrap">
              <EventImage event={base} preview="link" />
              <Text size="sm" style={{ overflowWrap: "anywhere" }}>
                {base.header}
              </Text>
            </Group>
            <TagsInput
              label={t("field.tags")}
              placeholder={t("components.imageTagEditor.addATag")}
              value={tags}
              onChange={setTags}
              disabled={saving}
              data-autofocus
            />
            {error && (
              <Alert color="danger" role="alert">
                {error}
              </Alert>
            )}
            <Group justify="end" gap="xs">
              <Button variant="default" disabled={saving} onClick={() => setBase(null)}>
                {t("common.cancel")}
              </Button>
              <Button loading={saving} onClick={() => void save()}>
                {t("components.imageTagEditor.saveTags")}
              </Button>
            </Group>
          </Stack>
        </Modal>
      )}
    </>
  );
}
