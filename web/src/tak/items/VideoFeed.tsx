import { ActionIcon, Button, CopyButton, Group, Stack, Text, Tooltip } from "@mantine/core";
import { IconCheck, IconCopy, IconPlayerPlay } from "@tabler/icons-react";
import { isBrowserPlayable } from "../../media/source.ts";
import type { TakItem } from "../cot.ts";
import { labelOf } from "../items.ts";
import { openVideo } from "../video/store.ts";

/** The URL as shown on screen; copying still gives the real one. */
export const maskCredentials = (url: string) =>
  url
    .replace(/\/\/([^/@:]+):[^/@]+@/, "//$1:•••@")
    .replace(/([?&](?:pass|password|pwd|token)=)[^&]*/gi, "$1•••");

/** An item's video feed: opened in the floating player when a browser can, otherwise its URL to open elsewhere. */
export const VideoFeed = ({
  item,
}: {
  item: TakItem & { video: NonNullable<TakItem["video"]> };
}) => {
  const { video } = item;
  const playable = isBrowserPlayable(video.url);

  return (
    <Stack gap={6}>
      {playable ? (
        <Button
          variant="default"
          size="xs"
          leftSection={<IconPlayerPlay size={14} />}
          onClick={() =>
            openVideo({ name: video.alias ?? labelOf(item), url: video.url, itemUid: item.uid })
          }
        >
          Open video
        </Button>
      ) : (
        <Text fz="xs" c="dimmed">
          This stream can't play in a browser. Open it in a video player such as VLC.
        </Text>
      )}
      <Group gap={4} wrap="nowrap" align="flex-start">
        <Text fz="xs" className="tak-mono" style={{ overflowWrap: "anywhere" }}>
          {maskCredentials(video.url)}
        </Text>
        <CopyButton value={video.url}>
          {({ copied, copy }) => (
            <Tooltip label={copied ? "Copied" : "Copy video URL"} withArrow>
              <ActionIcon
                variant="subtle"
                color="gray"
                size="sm"
                onClick={copy}
                aria-label="Copy video URL"
              >
                {copied ? <IconCheck size={16} /> : <IconCopy size={16} />}
              </ActionIcon>
            </Tooltip>
          )}
        </CopyButton>
      </Group>
    </Stack>
  );
};
