import {
  ActionIcon,
  Badge,
  Button,
  CloseButton,
  CopyButton,
  Group,
  Menu,
  Stack,
  Text,
  TextInput,
  UnstyledButton,
} from "@mantine/core";
import {
  IconCopy,
  IconCurrentLocation,
  IconDots,
  IconLink,
  IconPlayerPlay,
  IconPlus,
  IconSend,
  IconTrash,
  IconVideo,
  IconVideoOff,
} from "@tabler/icons-react";
import { useState } from "react";
import { type RecipientGroup, SendTo } from "../contacts/SendTo.tsx";
import type { TakItem } from "../cot.ts";
import { labelOf } from "../items.ts";
import { maskCredentials } from "../items/VideoFeed.tsx";
import { streamFormat, type VideoAlias } from "./aliases.ts";
import type { OpenVideo } from "./store.ts";

/** One row: a saved alias, or the feed a map item carries. */
export type VideoEntry = {
  key: string;
  name: string;
  url: string;
  alias?: VideoAlias;
  item?: TakItem;
};

/** Saved aliases first, then the streams on map items, as ATAK's Video tool lists both. */
export const videoEntries = (aliases: VideoAlias[], items: TakItem[]): VideoEntry[] => [
  ...aliases
    .toSorted((a, b) => a.alias.localeCompare(b.alias))
    .map((alias) => ({ key: alias.uid, name: alias.alias, url: alias.url, alias })),
  ...items
    .filter((item) => item.video)
    .map((item) => ({
      key: `item:${item.uid}`,
      name: item.video?.alias ?? labelOf(item),
      url: item.video?.url ?? "",
      item,
    })),
];

const describe = (entry: VideoEntry) => {
  const { label, playable } = streamFormat(entry.url);
  return [
    label,
    playable ? undefined : "cannot play in a browser",
    entry.item ? `on marker ${labelOf(entry.item)}` : undefined,
    entry.alias?.from ? `from ${entry.alias.from}` : undefined,
  ]
    .filter(Boolean)
    .join(" · ");
};

/** A name for a pasted address: its last path part, as ATAK suggests one. */
export const nameFromUrl = (url: string) =>
  url
    .split(/[?#]/, 1)[0]
    ?.split("/")
    .filter((part) => part && !part.includes(":") && part !== "whep" && !part.endsWith(".m3u8"))
    .at(-1) ?? url;

export const isStreamAddress = (url: string) => /^[a-z][a-z0-9+.-]*:\/\/\S+$/i.test(url.trim());

type Props = {
  aliases: VideoAlias[];
  items: TakItem[];
  playingUrl: string | undefined;
  contacts: RecipientGroup[];
  sendReason: string | undefined;
  onPlay: (video: OpenVideo) => void;
  onShowItem: (item: TakItem) => void;
  onAdd: (alias: VideoAlias) => void;
  onRemove: (uid: string) => void;
  onSend: (alias: VideoAlias, callsigns: string[]) => void;
  onClose: () => void;
};

/** ATAK's Video tool: saved streams and those on map items, with their formats; add and send links. */
export const VideoList = ({
  aliases,
  items,
  playingUrl,
  contacts,
  sendReason,
  onPlay,
  onShowItem,
  onAdd,
  onRemove,
  onSend,
  onClose,
}: Props) => {
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [sending, setSending] = useState<VideoAlias>();
  const entries = videoEntries(aliases, items);
  const valid = isStreamAddress(url);

  const draft = (): VideoAlias => ({
    uid: crypto.randomUUID(),
    alias: name.trim() || nameFromUrl(url.trim()),
    url: url.trim(),
    time: Date.now(),
  });
  const add = () => {
    const alias = draft();
    onAdd(alias);
    setUrl("");
    setName("");
    return alias;
  };

  return (
    <section className="tak-video-list" aria-label="Video">
      <Group justify="space-between" wrap="nowrap" mb={6}>
        <Group gap={6}>
          <IconVideo size={16} aria-hidden />
          <Text fw={600}>Video</Text>
        </Group>
        <CloseButton size="sm" aria-label="Close the video list" onClick={onClose} />
      </Group>
      <Stack gap={4} className="tak-video-rows">
        {entries.length === 0 && (
          <Text fz="xs" c="dimmed">
            No streams yet. Add a link below; streams on map items show up here too.
          </Text>
        )}
        {entries.map((entry) => {
          const { playable } = streamFormat(entry.url);
          const Icon = playable ? IconVideo : IconVideoOff;
          const play = () => onPlay({ name: entry.name, url: entry.url, itemUid: entry.item?.uid });
          return (
            <Group
              key={entry.key}
              className="tak-video-row"
              data-playing={entry.url === playingUrl || undefined}
              data-disabled={!playable || undefined}
              gap={8}
              wrap="nowrap"
            >
              <UnstyledButton
                className="tak-video-row-main"
                onClick={play}
                disabled={!playable}
                aria-label={playable ? `Play ${entry.name}` : undefined}
              >
                <Group gap={8} wrap="nowrap">
                  <Icon size={16} aria-hidden />
                  <Stack gap={0} style={{ minWidth: 0 }}>
                    <Text fz="sm" fw={500} truncate>
                      {entry.name}
                    </Text>
                    <Text fz="xs" c="dimmed" truncate>
                      {describe(entry)}
                    </Text>
                  </Stack>
                </Group>
              </UnstyledButton>
              {!playable && (
                <Badge size="sm" variant="outline" color="warning">
                  Needs gateway
                </Badge>
              )}
              <Menu position="bottom-end" withinPortal>
                <Menu.Target>
                  <ActionIcon variant="subtle" color="gray" aria-label={`More for ${entry.name}`}>
                    <IconDots size={16} />
                  </ActionIcon>
                </Menu.Target>
                <Menu.Dropdown>
                  <Menu.Label>{maskCredentials(entry.url)}</Menu.Label>
                  {playable && (
                    <Menu.Item leftSection={<IconPlayerPlay size={14} />} onClick={play}>
                      Play
                    </Menu.Item>
                  )}
                  {entry.item && (
                    <Menu.Item
                      leftSection={<IconCurrentLocation size={14} />}
                      onClick={() => entry.item && onShowItem(entry.item)}
                    >
                      Show the marker
                    </Menu.Item>
                  )}
                  <CopyButton value={entry.url}>
                    {({ copy }) => (
                      <Menu.Item leftSection={<IconCopy size={14} />} onClick={copy}>
                        Copy address
                      </Menu.Item>
                    )}
                  </CopyButton>
                  <Menu.Item
                    leftSection={<IconSend size={14} />}
                    disabled={!!sendReason}
                    onClick={() =>
                      setSending(
                        entry.alias ?? {
                          uid: crypto.randomUUID(),
                          alias: entry.name,
                          url: entry.url,
                          time: Date.now(),
                        },
                      )
                    }
                  >
                    Send link to…
                  </Menu.Item>
                  {entry.alias && (
                    <Menu.Item
                      color="danger"
                      leftSection={<IconTrash size={14} />}
                      onClick={() => entry.alias && onRemove(entry.alias.uid)}
                    >
                      Remove
                    </Menu.Item>
                  )}
                </Menu.Dropdown>
              </Menu>
            </Group>
          );
        })}
      </Stack>
      <form
        className="tak-video-add"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) add();
        }}
      >
        <Text fz="xs" fw={600} mb={4}>
          Add a video link
        </Text>
        <Stack gap={6}>
          <TextInput
            size="xs"
            leftSection={<IconLink size={14} />}
            placeholder="https://… (WebRTC or HLS address)"
            aria-label="Video address"
            value={url}
            onChange={(e) => setUrl(e.currentTarget.value)}
            error={
              url && !valid ? "An address like https://host/path or rtsp://host/path" : undefined
            }
          />
          {url && (
            <TextInput
              size="xs"
              placeholder={valid ? nameFromUrl(url.trim()) : "Name"}
              aria-label="Name"
              value={name}
              onChange={(e) => setName(e.currentTarget.value)}
            />
          )}
          <Text fz="xs" c="dimmed">
            A browser plays WebRTC (WHEP) and HLS. The streaming server offers WebRTC on port 9889
            and HLS on 9888.
          </Text>
          <Group gap={6}>
            <Button type="submit" size="xs" leftSection={<IconPlus size={14} />} disabled={!valid}>
              Add
            </Button>
            <Button
              size="xs"
              variant="default"
              leftSection={<IconSend size={14} />}
              disabled={!valid || !!sendReason}
              title={sendReason}
              onClick={() => setSending(add())}
            >
              Send link to…
            </Button>
          </Group>
        </Stack>
      </form>
      <SendTo
        what={`Video link ${sending?.alias ?? ""}`}
        contacts={contacts}
        disabledReason={sendReason}
        opened={!!sending}
        onClose={() => setSending(undefined)}
        onSend={(callsigns) => {
          if (sending) onSend(sending, callsigns);
        }}
      />
    </section>
  );
};
