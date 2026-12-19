import { Group, Image, Switch, Text, ThemeIcon } from "@mantine/core";
import { IconFile } from "@tabler/icons-react";
import type { Attachment } from "./attachments.ts";

const IMAGE = /\.(jpe?g|png|gif|webp|heic)$/i;
const isImage = (a: Attachment) => !!a.hash || IMAGE.test(a.name);
const MAX_THUMBS = 3;

/** WinTAK's "Include attachments?": a switch, on by default, with the files it sends. */
export const IncludeAttachments = ({
  attachments,
  description,
  checked,
  onChange,
}: {
  attachments: Attachment[];
  description: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) => {
  if (attachments.length === 0) return null;
  const photos = attachments.every(isImage);
  const n = attachments.length;
  const noun = photos ? (n === 1 ? "photo" : "photos") : n === 1 ? "attachment" : "attachments";
  return (
    <Group gap="sm" wrap="nowrap" justify="space-between">
      <Switch
        size="sm"
        label={`Include ${n} ${noun}`}
        description={description}
        checked={checked}
        onChange={(e) => onChange(e.currentTarget.checked)}
      />
      <Group gap={6} wrap="nowrap" className="tak-send-thumbs" data-off={!checked || undefined}>
        {attachments.slice(0, MAX_THUMBS).map((a) =>
          isImage(a) ? (
            <Image key={a.url} src={a.url} alt={a.name} w={40} h={40} radius="sm" fit="cover" />
          ) : (
            <ThemeIcon key={a.url} variant="default" size={40} title={a.name}>
              <IconFile size={16} />
            </ThemeIcon>
          ),
        )}
        {n > MAX_THUMBS && (
          <Text fz="xs" c="dimmed">
            +{n - MAX_THUMBS}
          </Text>
        )}
      </Group>
    </Group>
  );
};
