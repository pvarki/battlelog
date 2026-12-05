import { Box, Button, Checkbox, Group, Image, Modal, Radio, Stack } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { useEffect, useState } from "react";
import type { TakItem } from "../core/cot.ts";
import { sendPhotoPackage } from "../core/datapackage.ts";
import { labelOf } from "../core/items.ts";
import { attachPhotoLink } from "../core/writes.ts";
import { notifyWrite } from "../ui/notify.ts";
import { type RecipientGroup, RecipientPicker } from "../ui/SendTo.tsx";

type Props = {
  item: TakItem;
  callsign: string;
  /** TAK users a photo can be sent to. */
  contacts: RecipientGroup[];
  /** The photo picked to attach; null closes the dialog. */
  photo: File | null;
  onClose: () => void;
};

/**
 * Picks a photo and delivers it to TAK in one or both ways: as a link in the
 * item's remarks (every client shows it) and as an ATAK data package, which
 * lands in the marker's own attachments on ATAK.
 */
export const AttachPhoto = ({ item, callsign, contacts, photo, onClose }: Props) => {
  const [preview, setPreview] = useState<string>();
  const [link, setLink] = useState(true);
  const [toAtak, setToAtak] = useState(true);
  const [audience, setAudience] = useState<"everyone" | "chosen">("everyone");
  const [chosen, setChosen] = useState<string[]>([]);
  useEffect(() => {
    if (!photo) return;
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  const recipients = audience === "everyone" ? [] : chosen;
  const nothingToDo =
    (!link && !toAtak) || (toAtak && audience === "chosen" && chosen.length === 0);

  const attach = async () => {
    if (!photo) return;
    onClose();
    const failed = (what: string) => (err: unknown) =>
      notifications.show({
        color: "danger",
        title: `Photo not ${what}`,
        message: err instanceof Error ? err.message : String(err),
      });
    if (link) await attachPhotoLink(item, photo, callsign).then(notifyWrite, failed("linked"));
    if (toAtak) {
      await sendPhotoPackage(item, photo, callsign, recipients).then(
        () =>
          notifications.show({
            color: "success",
            message: `Photo sent to ${recipients.length ? recipients.join(", ") : "every TAK user"}`,
          }),
        failed("sent to ATAK users"),
      );
    }
  };

  return (
    <Modal opened={!!photo} onClose={onClose} title={`Attach photo to ${labelOf(item)}`} centered>
      <Stack gap="sm">
        {/* A set height whatever the photo's shape, and before it has loaded. */}
        <Box h={280}>
          {preview && (
            <Image src={preview} alt="Photo to attach" radius="sm" h="100%" fit="contain" />
          )}
        </Box>
        <Checkbox
          size="xs"
          label="Link it in the remarks"
          description="Every TAK client shows the link; BattleLog shows the photo."
          checked={link}
          onChange={(e) => setLink(e.currentTarget.checked)}
        />
        <Checkbox
          size="xs"
          label="Send it to ATAK users"
          description="Arrives in the marker's attachments, as when sent from ATAK."
          checked={toAtak}
          onChange={(e) => setToAtak(e.currentTarget.checked)}
        />
        {/* Disabled rather than hidden, so the choices don't resize the dialog. */}
        <Stack gap="xs" pl="lg">
          <Radio.Group value={audience} onChange={(v) => setAudience(v as typeof audience)}>
            <Group gap="md">
              <Radio size="xs" value="everyone" label="Everyone" disabled={!toAtak} />
              <Radio size="xs" value="chosen" label="Chosen users" disabled={!toAtak} />
            </Group>
          </Radio.Group>
          <RecipientPicker
            contacts={contacts}
            value={chosen}
            onChange={setChosen}
            disabled={!toAtak || audience !== "chosen"}
          />
        </Stack>
        <Group justify="flex-end" gap="xs">
          <Button size="xs" variant="default" onClick={onClose}>
            Cancel
          </Button>
          <Button size="xs" onClick={() => void attach()} disabled={nothingToDo} data-autofocus>
            Attach
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
};
