import { Alert, Button, Group, Modal, NumberInput, Stack, TagsInput, Text } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconPhotoPlus } from "@tabler/icons-react";
import { useState } from "react";
import { publishImage } from "../events/image-events.ts";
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
        data-tour="upload-images"
        onClick={() => {
          setImages([]);
          setTags(initialTags);
          setLat("");
          setLng("");
          setError("");
          setOpened(true);
        }}
      >
        Upload images
      </Button>
      <Modal
        opened={opened}
        onClose={() => !saving && setOpened(false)}
        title="Upload images"
        size="lg"
      >
        <Stack gap="sm">
          <Text size="sm">
            Each picture creates a separate event with its caption as the header.
          </Text>
          <TagsInput
            label="Tags for all pictures"
            placeholder="Add shared tags"
            value={tags}
            onChange={setTags}
            disabled={saving}
          />
          <ImageEditor
            mode="events"
            items={images}
            label="JPEG, PNG or WebP · up to 12 MiB and 25 megapixels each"
            onChange={setImages}
            onBusy={setUploading}
            disabled={saving}
          />
          <Group grow align="start">
            <NumberInput
              label="Latitude"
              placeholder="Optional"
              min={-90}
              max={90}
              hideControls
              value={lat}
              onChange={setLat}
              disabled={saving}
            />
            <NumberInput
              label="Longitude"
              placeholder="Optional"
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
              Enter both coordinates to place the pictures on the map.
            </Text>
          )}
          {error && (
            <Alert color="danger" role="alert">
              {error}
            </Alert>
          )}
          <Group justify="end" gap="xs">
            <Button px="xs" variant="default" disabled={saving} onClick={() => setOpened(false)}>
              Cancel
            </Button>
            <Button
              px="xs"
              loading={saving}
              disabled={uploading || !images.length || incomplete}
              onClick={() => void publish()}
            >
              {images.length > 1 ? `Publish ${images.length} events` : "Publish image event"}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </>
  );
}
