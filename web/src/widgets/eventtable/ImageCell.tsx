import { Button, Modal, Stack, Text } from "@mantine/core";
import { useState } from "react";
import { api, type EventResponse } from "../../api.ts";
import { getPath, setPath } from "../../event-binding/paths.ts";
import { t } from "../../i18n/index.ts";
import { type ImageItem, readImages } from "../../media/images.ts";
import { ImageEditor } from "../../media/Images.tsx";
import { ImageStrip } from "../../media/ImageViewer.tsx";

export function ImageCell({
  event,
  field,
  editable,
}: {
  event: EventResponse;
  field: string;
  editable: boolean;
}) {
  const items = readImages(getPath(event.data, field));
  const [base, setBase] = useState<EventResponse | null>(null),
    [draft, setDraft] = useState<ImageItem[]>([]),
    [busy, setBusy] = useState(false),
    [saving, setSaving] = useState(false),
    [error, setError] = useState("");
  const save = async () => {
    if (!base) return;
    setSaving(true);
    setError("");
    try {
      const res = await api.events[":eventId"].$patch({
        param: { eventId: base.eventId },
        json: { data: setPath(base.data, field, draft), baseId: base.id },
      });
      if (!res.ok) throw new Error((await res.json()).error);
      setBase(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  };
  return (
    <>
      <ImageStrip items={items} />
      {editable && (
        <Button
          variant="subtle"
          size="compact-xs"
          onClick={() => {
            setBase(event);
            setDraft(items);
            setError("");
          }}
        >
          {t("widgets.eventtable.editImages")}
        </Button>
      )}
      <Modal
        opened={!!base}
        onClose={() => setBase(null)}
        title={t("widgets.eventtable.eventImages")}
      >
        <Stack>
          <ImageEditor
            mode={base?.type === "image" && field === "images" ? "single" : "attachments"}
            items={draft}
            onChange={setDraft}
            onBusy={setBusy}
            disabled={saving}
          />
          {error && (
            <Text role="alert" c="red">
              {error}
            </Text>
          )}
          <Button loading={saving} disabled={busy} onClick={() => void save()}>
            {t("widgets.eventtable.saveImages")}
          </Button>
        </Stack>
      </Modal>
    </>
  );
}
