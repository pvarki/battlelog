import { Alert, Button, Group, Modal, NumberInput, Stack, TagsInput, Text } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconPhotoPlus } from "@tabler/icons-react";
import { useState } from "react";
import { publishImage } from "../events/image-events.ts";
import { t } from "../i18n/index.ts";
import type { ImageDraft } from "../media/images.ts";
import { ImageEditor } from "../media/Images.tsx";
import { useIsMobile } from "../viewport.ts";

export function ImageEventUpload({
  initialTags = [],
  onPublished,
}: {
  initialTags?: string[];
  onPublished?: () => void;
}) {
  const isMobile = useIsMobile();
  const [opened, setOpened] = useState(false);
  const [images, setImages] = useState<ImageDraft[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [lat, setLat] = useState<number | string>("");
  const [lng, setLng] = useState<number | string>("");
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const point = typeof lat === "number" && typeof lng === "number" ? { lat, lng } : undefined;
  const incomplete = (lat !== "" || lng !== "") && !point;

  const publish = async () => {
    setSaving(true);
    setError("");
    let published = 0;
    try {
      for (const picture of images) {
        await publishImage(picture, tags, point);
        published++;
      }
      setOpened(false);
    } catch (err) {
      // Only retry pictures that haven't already become events.
      setImages(images.slice(published));
      setError(err instanceof Error ? err.message : "Could not publish images");
    } finally {
      setSaving(false);
      if (published) {
        notifications.show({
          color: "success",
          message: `Published ${published} image event${published === 1 ? "" : "s"}`,
        });
        onPublished?.();
      }
    }
  };

  return (
    <>
      <Button
        variant="default"
        size="xs"
        px="xs"
        style={{ flexShrink: 0 }}
        leftSection={!isMobile && <IconPhotoPlus size={14} />}
        onClick={() => {
          setImages([]);
          setTags(initialTags);
          setLat("");
          setLng("");
          setError("");
          setOpened(true);
        }}
      >
        {t("components.imageEventUpload.uploadImages")}
      </Button>
      <Modal
        opened={opened}
        onClose={() => !saving && setOpened(false)}
        title={t("components.imageEventUpload.uploadImages")}
        size="lg"
      >
        <Stack gap="sm">
          <Text size="sm">{t("components.imageEventUpload.eachPictureCreatesASeparate")}</Text>
          <TagsInput
            label={t("components.imageEventUpload.tagsForAllPictures")}
            placeholder={t("components.imageEventUpload.addSharedTags")}
            value={tags}
            onChange={setTags}
            disabled={saving}
          />
          <ImageEditor
            mode="events"
            items={images}
            label={t("components.imageEventUpload.jpegPngOrWebpUp")}
            onChange={setImages}
            onBusy={setUploading}
            disabled={saving}
          />
          <Group grow align="start">
            <NumberInput
              label={t("field.latitude")}
              placeholder={t("components.imageEventUpload.optional")}
              min={-90}
              max={90}
              hideControls
              value={lat}
              onChange={setLat}
              disabled={saving}
            />
            <NumberInput
              label={t("field.longitude")}
              placeholder={t("components.imageEventUpload.optional")}
              min={-180}
              max={180}
              hideControls
              value={lng}
              onChange={setLng}
              disabled={saving}
            />
          </Group>
          {incomplete && (
            <Text size="xs" c="dimmed">
              {t("components.imageEventUpload.enterBothCoordinatesToPlace")}
            </Text>
          )}
          {error && (
            <Alert color="danger" role="alert">
              {error}
            </Alert>
          )}
          <Group justify="end" gap="xs">
            <Button px="xs" variant="default" disabled={saving} onClick={() => setOpened(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              px="xs"
              loading={saving}
              disabled={uploading || !images.length || incomplete}
              onClick={() => void publish()}
            >
              {images.length > 1
                ? `Publish ${images.length} events`
                : t("components.imageEventUpload.publishImageEvent")}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </>
  );
}
