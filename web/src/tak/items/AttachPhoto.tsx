import { Button, Group, Image, Modal, Stack, Text } from "@mantine/core";
import { useEffect, useState } from "react";
import type { TakItem } from "../cot.ts";
import { labelOf } from "../items.ts";

type Props = {
  item: TakItem;
  /** The photo picked to attach; null closes the dialog. */
  photo: File | null;
  /** Keeps the photo with the item's local draft. */
  onKeep: (photo: File) => void;
  onClose: () => void;
};

/** Keeps a photo with the item in this browser, as ATAK attaches one on the device; sending it is a separate, explicit step. */
export const AttachPhoto = ({ item, photo, onKeep, onClose }: Props) => {
  const [preview, setPreview] = useState<string>();
  useEffect(() => {
    if (!photo) return;
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  return (
    <Modal opened={!!photo} onClose={onClose} title={`Attach photo to ${labelOf(item)}`} centered>
      <Stack gap="sm">
        {preview && (
          <Image src={preview} alt="Photo to attach" radius="sm" mah={280} fit="contain" />
        )}
        <Text fz="xs" c="dimmed">
          Kept with this item's draft in this browser. Nothing is uploaded. To share it, send the
          item to chosen people with its photos.
        </Text>
        <Group justify="flex-end" gap="xs">
          <Button size="xs" variant="default" onClick={onClose}>
            Cancel
          </Button>
          <Button
            size="xs"
            onClick={() => {
              if (photo) onKeep(photo);
              onClose();
            }}
            data-autofocus
          >
            Keep photo
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
};
